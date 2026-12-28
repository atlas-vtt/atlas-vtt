import type { LayerPlay, MusicPlay, SoundInfo } from '../soundTypes';
import { FRAMES_PER_MS } from './soundMath';

export interface LoopRange {
  startFrame: number;
  endFrame: number;
}

/**
 * A stretch of a play that one sound fills. A layer and a list of one track have a single endless
 * span; each track of a longer list has a span of its own length.
 */
export interface TimelineSpan {
  sound: SoundInfo;
  /** Play frame (frames since the play's `startAt`) at which the span begins. */
  startPlayFrame: number;
  /** Null: never ends. */
  endPlayFrame: number | null;
  /** The range it goes round; null plays through once. */
  loop: LoopRange | null;
}

export function playFrameAt(startAt: number, tableMs: number): number {
  return Math.floor((tableMs - startAt) * FRAMES_PER_MS);
}

/** The sound's loop range, or the whole sound where it names none or a range that cannot be played. */
export function loopRangeOf(sound: SoundInfo): LoopRange {
  const loop = sound.loop;
  if (loop && Number.isInteger(loop.startFrame) && Number.isInteger(loop.endFrame) && loop.startFrame >= 0 && loop.startFrame < loop.endFrame && loop.endFrame <= sound.frames) {
    return loop;
  }
  return { startFrame: 0, endFrame: sound.frames };
}

/**
 * Where a play that goes round in one sound begins in it: its `fromFrame`, where that lies inside the sound; without
 * one, its loop in where the GM said so (`startAtLoopIn`), else its start.
 */
export function heldStart(play: { fromFrame?: number }, sound: SoundInfo): number {
  const from = play.fromFrame;
  if (from !== undefined) return Number.isInteger(from) && from > 0 && from < sound.frames ? from : 0;
  return sound.startAtLoopIn ? loopRangeOf(sound).startFrame : 0;
}

/** The sound's own frame that a span holds at `playFrame`. */
export function frameInSpan(span: TimelineSpan, playFrame: number): number {
  const elapsed = playFrame - span.startPlayFrame;
  if (elapsed <= 0) return 0;
  const loop = span.loop;
  if (!loop || elapsed < loop.endFrame) return elapsed;
  return loop.startFrame + ((elapsed - loop.startFrame) % (loop.endFrame - loop.startFrame));
}

/** Frames from a sound's frame up to where it stops or wraps. */
export function framesToWrap(span: TimelineSpan, frame: number): number {
  return (span.loop ? span.loop.endFrame : span.sound.frames) - frame;
}

/** A small seeded generator: the same seed gives every client the same numbers. */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled(count: number, seed: number): number[] {
  const order = Array.from({ length: count }, (_, index) => index);
  const random = mulberry32(seed);
  for (let i = count - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    const swap = order[i] ?? 0;
    order[i] = order[j] ?? 0;
    order[j] = swap;
  }
  return order;
}

function passSeed(seed: number, pass: number): number {
  return Math.imul(seed ^ pass, 0x9e3779b1) ^ (pass * 0x85ebca6b);
}

/**
 * The order of a list's tracks in one pass through it. Each pass of a shuffled list has its own
 * order, and never begins with the track the last pass ended on: where the two meet, the first two
 * trade places, which leaves the pass's own last track alone from three tracks up. Two tracks can
 * only alternate, so they keep one order.
 */
export function listOrder(count: number, seed: number, shuffle: boolean, pass: number): number[] {
  if (!shuffle || count < 2) return Array.from({ length: count }, (_, index) => index);
  if (count === 2) return shuffled(2, seed);
  const order = shuffled(count, passSeed(seed, pass));
  if (pass > 0 && order[0] === shuffled(count, passSeed(seed, pass - 1))[count - 1]) {
    const second = order[1] ?? 0;
    order[1] = order[0] ?? 0;
    order[0] = second;
  }
  return order;
}

/** One pass through a list, in the order it really plays, and the frame of the list it begins on. */
export interface ListPass {
  tracks: SoundInfo[];
  startFrame: number;
  frames: number;
}

/** The pass a frame of the list lies in. */
export function passAt(play: MusicPlay, listFrame: number): ListPass | null {
  const tracks = play.tracks.filter((track) => track.frames > 0);
  if (tracks.length === 0) return null;
  const frames = tracks.reduce((sum, track) => sum + track.frames, 0);
  const pass = Math.floor(listFrame / frames);
  const ordered = listOrder(tracks.length, play.seed, play.shuffle, pass).flatMap((index) => tracks[index] ?? []);
  return { tracks: ordered, startFrame: pass * frames, frames };
}

/** The frame of the list `playFrame` stands at. A track held for good stays where it was taken up. */
export function listFrameAt(play: MusicPlay, playFrame: number): number {
  const taken = play.listFrame ?? 0;
  return play.repeat === 'one' ? taken : taken + Math.max(0, playFrame);
}

/**
 * A list's tracks in the order they are heard from a table time on, the one that sounds then first, each
 * once: the rest of this pass, then the next one where the list goes round. A track held for good is alone.
 */
export function tracksFrom(play: MusicPlay, tableMs: number): SoundInfo[] {
  const now = musicSpanAt(play, playFrameAt(play.startAt, tableMs));
  if (now === null) return [];
  if (now.endPlayFrame === null) return [now.sound];
  const taken = play.listFrame ?? 0;
  const pass = passAt(play, now.startPlayFrame + taken);
  const at = pass === null ? -1 : passIndex(pass, now.startPlayFrame + taken);
  if (pass === null || at < 0) return [now.sound];
  const next = play.repeat === 'off' ? null : passAt(play, pass.startFrame + pass.frames);
  return [...new Set([...pass.tracks.slice(at), ...(next?.tracks ?? [])])];
}

/** Which track of the pass begins at `listFrame`; -1 for none. */
function passIndex(pass: ListPass, listFrame: number): number {
  let start = pass.startFrame;
  return pass.tracks.findIndex((track) => {
    const begins = start === listFrame;
    start += track.frames;
    return begins;
  });
}

function spanInPass(pass: ListPass, listFrame: number, taken: number): TimelineSpan | null {
  let start = pass.startFrame;
  for (const track of pass.tracks) {
    if (listFrame < start + track.frames) return { sound: track, startPlayFrame: start - taken, endPlayFrame: start + track.frames - taken, loop: null };
    start += track.frames;
  }
  return null;
}

/** The span of a music list at `playFrame`, which may lie before the list began (its first track). Past the end of a list that stops there is nothing. */
export function musicSpanAt(play: MusicPlay, playFrame: number): TimelineSpan | null {
  const taken = play.listFrame ?? 0;
  const firstPass = passAt(play, taken);
  if (!firstPass) return null;
  if (play.repeat === 'one' || (firstPass.tracks.length === 1 && play.repeat !== 'off')) {
    const held = spanInPass(firstPass, taken, taken)?.sound ?? firstPass.tracks[0];
    // A play that begins inside the sound has the span begin that much before it.
    return held ? { sound: held, startPlayFrame: -heldStart(play, held), endPlayFrame: null, loop: loopRangeOf(held) } : null;
  }
  const frame = listFrameAt(play, playFrame);
  if (play.repeat === 'off') return frame < firstPass.startFrame + firstPass.frames ? spanInPass(firstPass, frame, taken) : null;
  const pass = passAt(play, frame);
  return pass && spanInPass(pass, frame, taken);
}

export function layerSpan(play: LayerPlay): TimelineSpan | null {
  const sound = play.sound;
  if (sound.frames <= 0) return null;
  return { sound, startPlayFrame: -heldStart(play, sound), endPlayFrame: null, loop: loopRangeOf(sound) };
}

/**
 * The sound's frame a music play that goes round in one sound begins at (its `fromFrame`, else the sound's own choice);
 * null for a play that goes on through a list. What a page is told, since it never hears of `startAtLoopIn`.
 */
export function musicHeldStart(play: MusicPlay): number | null {
  const held = musicSpanAt(play, 0);
  return held && held.endPlayFrame === null ? -held.startPlayFrame : null;
}
