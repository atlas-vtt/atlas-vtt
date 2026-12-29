import type { SoundBuffer, SoundSourceNode } from './audioNodes';
import { SOUND_RATE } from './soundMath';
import { frameInSpan, framesToWrap, type TimelineSpan } from './soundTimeline';
import { RunBase, START_MARGIN_SECONDS, type RunDeps } from './runBase';

export { CROSSFADE_SECONDS, SOUND_GAIN_GLIDE_SECONDS, type RunDeps, type SoundRun } from './runBase';

/** Decoded audio kept ahead: about 8 MB per voice. */
const AHEAD_SECONDS = 20;
const WINDOW_FRAMES = 5 * SOUND_RATE;
/**
 * A run's first window is short: a press waits for its decode, which grows with the window, and the windows
 * after it are decoded while it sounds. Two seconds outlast a tick slowed to once a second (a tab in the back).
 */
export const FIRST_WINDOW_FRAMES = 2 * SOUND_RATE;
/**
 * What a late window aims past now once the run sounds, the time it takes to read and decode one, so the
 * windows after it still land on their exact frames.
 */
const JOIN_LEAD_SECONDS = 0.15;
/**
 * What a late FIRST window aims past now: only the start margin. Nothing sounds yet that a gap could break, and
 * a window that arrives later than this starts that much into itself, faded up, as any late start does: a press
 * is heard as soon as its window is decoded, not a fixed 150 ms on.
 */
export const FIRST_JOIN_LEAD_SECONDS = START_MARGIN_SECONDS;

/** A sound up to 60 s: decoded once and looped by the source itself, which is sample-exact. */
export class BufferRun extends RunBase {
  private source: SoundSourceNode | null = null;
  /** Holds its buffer from the first pump to `dispose`, or until a failure says to ask again. */
  private retained = false;
  /** Its bytes came and no place was left to start in: nothing more will come of this run. */
  private tooLate = false;

  get waiting(): boolean {
    return this.source === null && !this.finishing && !this.tooLate;
  }

  pump(): void {
    if (this.retained || this.disposed || this.finishing || this.backingOff) return;
    const key = this.span.sound.key;
    this.retained = true;
    this.deps.sources.retain(key).then(
      (buffer) => this.start(buffer),
      (error: unknown) => {
        if (this.retained) this.deps.sources.release(key);
        this.retained = false;
        this.failed(error);
      },
    );
  }

  boundaryFrame(nowFrame: number): number | null {
    const { span } = this;
    const loop = span.loop;
    if (!loop) return span.endPlayFrame === null ? null : this.ctxFrameOf(span.endPlayFrame);
    const frame = frameInSpan(span, this.playFrameOf(nowFrame));
    return nowFrame + Math.round((loop.endFrame - frame) * this.ratio);
  }

  override finishAt(ctxFrame: number, seconds: number): void {
    super.finishAt(ctxFrame, seconds);
    this.source?.stop(this.secondsOf(ctxFrame));
  }

  /** Loop points the GM moves while it plays reach the source that already goes round, as later windows of a long sound read them. */
  override follow(span: TimelineSpan, soundGain: number): void {
    super.follow(span, soundGain);
    const { source } = this;
    const loop = span.loop;
    if (!source?.loop || !loop) return;
    const start = loop.startFrame / SOUND_RATE;
    const end = loop.endFrame / SOUND_RATE;
    if (source.loopStart !== start) source.loopStart = start;
    if (source.loopEnd !== end) source.loopEnd = end;
  }

  override dispose(): void {
    if (this.retained) this.deps.sources.release(this.span.sound.key);
    this.retained = false;
    this.source?.stop();
    this.source?.disconnect();
    this.source = null;
    super.dispose();
  }

  private start(buffer: SoundBuffer): void {
    if (this.disposed || this.finishing) return;
    const { span } = this;
    const onTime = this.ctxFrameOf(span.startPlayFrame);
    const startFrame = Math.max(onTime, this.notBefore, this.nowFrame());
    const endFrame = span.endPlayFrame === null ? null : this.ctxFrameOf(span.endPlayFrame);
    if (endFrame !== null && startFrame >= endFrame) {
      this.tooLate = true;
      return;
    }
    const source = this.newSource(buffer);
    const loop = span.loop;
    if (loop) {
      source.loop = true;
      source.loopStart = loop.startFrame / SOUND_RATE;
      source.loopEnd = loop.endFrame / SOUND_RATE;
    }
    if (startFrame !== onTime || this.replacing) this.fadeUp(startFrame);
    source.start(this.secondsOf(startFrame), frameInSpan(span, this.playFrameOf(startFrame)) / SOUND_RATE);
    if (endFrame !== null) source.stop(this.secondsOf(endFrame));
    this.source = source;
  }
}

/**
 * A sound over 60 s: windows of 5 s decoded ahead and scheduled end to end, each on its exact frame of the
 * context's clock, also where the loop wraps from one window to the next. Holds about 20 s.
 */
export class WindowRun extends RunBase {
  /** The next play frame to decode. */
  private next: number;
  private busy = false;
  private placed = false;
  private readonly sources = new Set<SoundSourceNode>();
  private generation = 0;

  constructor(deps: RunDeps, span: TimelineSpan, anchor: number, notBefore: number, soundGain: number) {
    super(deps, span, anchor, notBefore, soundGain);
    this.next = Math.max(span.startPlayFrame, this.playFrameOf(notBefore));
  }

  get waiting(): boolean {
    return !this.finishing && (!this.placed || (this.unavailable && this.sources.size === 0));
  }

  pump(): void {
    if (this.busy || this.disposed || this.finishFrame !== null || this.backingOff) return;
    const { span } = this;
    if (span.endPlayFrame !== null && this.next >= span.endPlayFrame) return;
    if (this.ctxFrameOf(this.next) > this.nowFrame(AHEAD_SECONDS)) return;
    // Late: what was to come is gone, so go on from where the table is now.
    const earliest = this.nowFrame();
    const lead = this.placed ? JOIN_LEAD_SECONDS : FIRST_JOIN_LEAD_SECONDS;
    if (this.ctxFrameOf(this.next) < earliest) this.next = Math.max(this.next, this.playFrameOf(this.nowFrame(lead)));
    if (span.endPlayFrame !== null && this.next >= span.endPlayFrame) return;
    const frame = frameInSpan(span, this.next);
    const toEnd = span.endPlayFrame === null ? Infinity : span.endPlayFrame - this.next;
    const count = Math.min(this.placed ? WINDOW_FRAMES : FIRST_WINDOW_FRAMES, framesToWrap(span, frame), toEnd);
    const playFrame = this.next;
    this.busy = true;
    const generation = this.generation;
    this.deps.sources.decodeWindow(span.sound.key, frame, count).then(
      (buffer) => {
        this.busy = false;
        if (generation !== this.generation || this.disposed) return;
        this.place(buffer, playFrame, count);
      },
      (error: unknown) => {
        this.busy = false;
        // The file may come back before this window is due. A late retry catches up in pump().
        this.next = playFrame;
        if (!this.disposed) this.failed(error);
      },
    );
    this.next = playFrame + count;
  }

  /** The start of the next window not yet scheduled, or the end of the span. */
  boundaryFrame(): number | null {
    return this.ctxFrameOf(this.next);
  }

  override dispose(): void {
    this.generation++;
    for (const source of this.sources) {
      source.onended = null;
      source.stop();
      source.disconnect();
    }
    this.sources.clear();
    super.dispose();
  }

  private place(buffer: SoundBuffer, playFrame: number, count: number): void {
    const onTime = this.ctxFrameOf(playFrame);
    const end = this.ctxFrameOf(playFrame + count);
    const startFrame = Math.max(onTime, this.notBefore, this.nowFrame());
    if (startFrame >= end) return;
    const source = this.newSource(buffer);
    source.onended = (): void => {
      this.sources.delete(source);
      source.disconnect();
    };
    if (startFrame !== onTime || (this.replacing && !this.placed)) this.fadeUp(startFrame);
    source.start(this.secondsOf(startFrame), (startFrame - onTime) / this.deps.context.sampleRate);
    this.sources.add(source);
    this.placed = true;
  }
}
