import type { SoundBuffer, SoundContext, SoundGainNode, SoundSourceNode } from './audioNodes';
import { GainTrack } from './gainTrack';
import { SOUND_RATE } from './soundMath';
import { type TimelineSpan } from './soundTimeline';
import type { SoundSources } from './soundSources';

/** Time a source is given to be ready in, past the next render. */
export const START_MARGIN_SECONDS = 0.02;
/** A start that is not on its exact place fades up, as it comes in at some point of the waveform. */
const JOIN_SECONDS = 0.02;
export const CROSSFADE_SECONDS = 0.04;
const RETRY_SECONDS = 5;

/** A missing local copy can only be retried once the library has its bytes again. */
export class UnavailableSound extends Error {
  constructor(key: string, readonly available: () => boolean, cause: unknown) {
    super(`The copy of ${key} is unavailable.`, { cause });
  }
}

export interface RunDeps {
  context: SoundContext;
  sources: SoundSources;
  output: SoundGainNode;
  onError: (key: string, error: unknown) => void;
}

export interface SoundRun {
  readonly span: TimelineSpan;
  /** No more is coming: it has been told to end, or has ended. */
  readonly finishing: boolean;
  /** Whether the bytes for this run have arrived yet. */
  readonly waiting: boolean;
  /** A missing copy needs another lookup even while previously decoded windows play. */
  readonly unavailable: boolean;
  /** Called each tick; a run does whatever it has not done yet. */
  pump(): void;
  /** The next place at or after `nowFrame` where a restart cannot be heard much, in context frames. */
  boundaryFrame(nowFrame: number): number | null;
  /** Ends at a context frame, crossfading out over the time before it. */
  finishAt(ctxFrame: number, seconds: number): void;
  /** The same sound with another length or loudness, as a copy made while it played turned out. */
  follow(span: TimelineSpan, soundGain: number): void;
  dispose(): void;
}

/** How long a sound's gain takes to move to what its copy turned out to need. */
export const SOUND_GAIN_GLIDE_SECONDS = 2;

/** The span and its place on the context's clock, which both kinds of run share. */
export abstract class RunBase implements SoundRun {
  protected readonly node: SoundGainNode;
  protected readonly gain: GainTrack;
  protected readonly ratio: number;
  protected soundGain: number;
  protected finishFrame: number | null = null;
  protected disposed = false;
  /** Takes over from a run that fades out, so it fades up even where it starts on its exact place. */
  protected readonly replacing: boolean;
  private problemUntil = 0;
  private available: (() => boolean) | undefined;

  constructor(
    protected readonly deps: RunDeps,
    public span: TimelineSpan,
    /** Context frame of the play's frame 0. */
    protected readonly anchor: number,
    /** Nothing sounds before this context frame; a replacement crossfades in from here. */
    protected readonly notBefore: number,
    soundGain: number,
  ) {
    this.soundGain = soundGain;
    this.replacing = notBefore > Math.ceil(deps.context.currentTime * deps.context.sampleRate);
    this.ratio = deps.context.sampleRate / SOUND_RATE;
    this.node = deps.context.createGain();
    this.gain = new GainTrack(this.node.gain, soundGain, deps.context);
    this.node.connect(deps.output);
  }

  abstract readonly waiting: boolean;
  abstract pump(): void;
  abstract boundaryFrame(nowFrame: number): number | null;

  get finishing(): boolean {
    return this.finishFrame !== null;
  }

  /**
   * The same sound told anew: a copy that played while it was made has its real length and loudness now.
   * Later windows read the new span, and the level glides to the new gain, slowly enough to go unheard.
   */
  follow(span: TimelineSpan, soundGain: number): void {
    this.span = span;
    if (soundGain === this.soundGain || this.finishing) return;
    this.soundGain = soundGain;
    this.gain.move(soundGain, this.deps.context.currentTime, SOUND_GAIN_GLIDE_SECONDS);
  }

  finishAt(ctxFrame: number, seconds: number): void {
    this.finishFrame = ctxFrame;
    this.gain.fade(0, Math.max(this.deps.context.currentTime, (ctxFrame - seconds * this.deps.context.sampleRate) / this.deps.context.sampleRate), seconds);
  }

  dispose(): void {
    this.disposed = true;
    this.node.disconnect();
  }

  protected ctxFrameOf(playFrame: number): number {
    return this.anchor + Math.round(playFrame * this.ratio);
  }

  protected playFrameOf(ctxFrame: number): number {
    return Math.floor((ctxFrame - this.anchor) / this.ratio);
  }

  protected nowFrame(margin = START_MARGIN_SECONDS): number {
    const { context } = this.deps;
    return Math.ceil((context.currentTime + margin) * context.sampleRate);
  }

  protected secondsOf(ctxFrame: number): number {
    return ctxFrame / this.deps.context.sampleRate;
  }

  /** The gain for a source that comes in at some point of its audio, not on its exact place. */
  protected fadeUp(startFrame: number): void {
    const seconds = this.replacing ? CROSSFADE_SECONDS : JOIN_SECONDS;
    this.gain.join(0, this.soundGain, this.secondsOf(startFrame), seconds, 0);
  }

  protected newSource(buffer: SoundBuffer): SoundSourceNode {
    const source = this.deps.context.createBufferSource();
    source.buffer = buffer;
    source.connect(this.node);
    return source;
  }

  protected failed(error: unknown): void {
    this.deps.sources.forget(this.span.sound.key);
    this.deps.onError(this.span.sound.key, error);
    this.available = error instanceof UnavailableSound ? error.available : undefined;
    this.problemUntil = this.deps.context.currentTime + RETRY_SECONDS;
  }

  get unavailable(): boolean {
    return !this.finishing && this.available?.() === false;
  }

  /** True while a failure's wait lasts. A suspended context never reaches its end, nor needs to. */
  protected get backingOff(): boolean {
    return this.deps.context.currentTime < this.problemUntil || this.unavailable;
  }
}
