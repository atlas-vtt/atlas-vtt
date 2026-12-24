import { overlapArea, rectArea } from '../../src/geometry/rect';
import type { ReadStatblock } from '../../src/scanJob/scanJobTypes';
import type { BoxedStatblock, BoxPart } from '../../src/textReader/teach/boxes/boxTypes';
import { MATCH_IOU, PART_COVER } from './boxMatch';
import type { UnknownStatblock } from './unknownTruth';

/**
 * Which statblocks of the truth the frames a reading shows the user find, and why the others are
 * not found. A frame finds a statblock when it covers each required part by `PART_COVER` and its
 * ground over the required ground reaches `MATCH_IOU`, as `boxMatch` asks, with the statblock's
 * extras neither credited nor charged. Frames and statblocks pair one to one, most shared ground
 * first; a frame on a look-alike is neither right nor junk. The harness's own code, so no reader
 * moves what counts as found.
 */

/** Why a statblock of the truth is wrong in a reading; `unread` is found with nothing read into it. */
export type Failure = 'missed' | 'merged' | 'split' | 'swollen' | 'stray-part' | 'unread' | 'name';
export const FAILURES: readonly Failure[] = ['missed', 'merged', 'split', 'swollen', 'stray-part', 'unread', 'name'];

/** A frame part this much inside a statblock's parts and extras belongs to it; less is a stray part (a page number, a caption, a neighbour's text). */
const OWN_PART = 0.5;
/** Each required part this much covered: framed whole, not cut. */
const WHOLE_COVER = 0.8;
/** Below this share of its required ground under any frame, a statblock was not framed at all. */
const TOUCHED = 0.1;

export interface Matching {
  /** Truth index → frame index, for the statblocks the user wants. */
  readonly found: ReadonlyMap<number, number>;
  /** Frames on no statblock of the truth, look-alikes included as none. */
  readonly junk: readonly number[];
  /** Frames on a look-alike. */
  readonly lookAlikes: number;
  /** Per statblock of the truth the user wants, what is wrong with its frame or name; absent where nothing is. */
  readonly failures: ReadonlyMap<number, readonly Failure[]>;
  /** Found statblocks framed whole: every required part covered, no stray part. */
  readonly whole: ReadonlySet<number>;
}

/** The frame a reading shows the user: its box, its frame on that page, and its parts beyond them. */
export function frameOf(statblock: ReadStatblock): BoxedStatblock {
  const own: BoxPart[] = [{ page: statblock.page, rect: statblock.rect }];
  if (statblock.continuation) own.push({ page: statblock.page, rect: statblock.continuation });
  return { parts: [...own, ...(statblock.furtherParts ?? [])] };
}

function shared(frame: BoxedStatblock, regions: readonly BoxPart[]): number {
  return frame.parts.reduce((sum, part) => sum + regions.reduce((inner, region) => inner + (region.page === part.page ? overlapArea(part.rect, region.rect) : 0), 0), 0);
}

function area(regions: readonly BoxPart[]): number {
  return regions.reduce((sum, part) => sum + rectArea(part.rect), 0);
}

function cover(frame: BoxedStatblock, part: BoxPart): number {
  const whole = rectArea(part.rect);
  return whole > 0 ? Math.min(1, shared(frame, [part]) / whole) : 0;
}

/** Ground shared with the required parts over the ground of both, the frame's ground on extras left out. */
function truthIou(frame: BoxedStatblock, truth: UnknownStatblock): number {
  const both = shared(frame, truth.parts);
  const all = area(truth.parts) + Math.max(0, area(frame.parts) - both - shared(frame, truth.extras));
  return all > 0 ? both / all : 0;
}

function finds(frame: BoxedStatblock, truth: UnknownStatblock): boolean {
  return truthIou(frame, truth) >= MATCH_IOU && truth.parts.every((part) => cover(frame, part) >= PART_COVER);
}

function strayParts(frame: BoxedStatblock, truth: UnknownStatblock): number {
  const own = [...truth.parts, ...truth.extras];
  return frame.parts.filter((part) => {
    const whole = rectArea(part.rect);
    return whole <= 0 || shared({ parts: [part] }, own) / whole < OWN_PART;
  }).length;
}

/** Truth index → frame index over the statblocks given, one to one, most shared ground first. */
export function pairUp(frames: readonly BoxedStatblock[], truths: readonly UnknownStatblock[]): Map<number, number> {
  const options: { truth: number; frame: number; iou: number }[] = [];
  truths.forEach((truth, at) => {
    frames.forEach((frame, index) => {
      if (finds(frame, truth)) options.push({ truth: at, frame: index, iou: truthIou(frame, truth) });
    });
  });
  options.sort((a, b) => b.iou - a.iou || a.truth - b.truth || a.frame - b.frame);
  const found = new Map<number, number>();
  const taken = new Set<number>();
  for (const option of options) {
    if (found.has(option.truth) || taken.has(option.frame)) continue;
    found.set(option.truth, option.frame);
    taken.add(option.frame);
  }
  return found;
}

/** Why a statblock no frame found is not found, judged by the frame that covers most of it. */
function missOf(at: number, frames: readonly BoxedStatblock[], truths: readonly UnknownStatblock[]): Failure {
  const truth = truths[at];
  if (!truth) return 'missed';
  const ground = area(truth.parts);
  let best: BoxedStatblock | null = null;
  let most = 0;
  for (const frame of frames) {
    const share = ground > 0 ? shared(frame, truth.parts) / ground : 0;
    if (share > most) {
      best = frame;
      most = share;
    }
  }
  if (!best || most < TOUCHED) return 'missed';
  const frame = best;
  const neighbour = truths.some((other, index) => index !== at && other.optional === null && area(other.parts) > 0 && shared(frame, other.parts) / area(other.parts) >= PART_COVER);
  if (neighbour) return 'merged';
  if (truth.parts.some((part) => cover(frame, part) < PART_COVER)) return 'split';
  return 'swollen';
}

/** `nameRight` tells whether the frame's statblock carries a name the truth accepts. */
export function matchFrames(frames: readonly BoxedStatblock[], truths: readonly UnknownStatblock[], nameRight: (truth: number, frame: number) => boolean): Matching {
  const all = pairUp(frames, truths);
  const found = new Map<number, number>();
  const failures = new Map<number, Failure[]>();
  const whole = new Set<number>();
  let lookAlikes = 0;
  truths.forEach((truth, at) => {
    const frame = all.get(at);
    if (truth.optional !== null) {
      if (frame !== undefined) lookAlikes++;
      return;
    }
    if (frame === undefined) {
      failures.set(at, [missOf(at, frames, truths)]);
      return;
    }
    found.set(at, frame);
    const shape = frames[frame];
    const stray = shape ? strayParts(shape, truth) : 1;
    const cut = shape ? truth.parts.some((part) => cover(shape, part) < WHOLE_COVER) : true;
    if (stray === 0 && !cut) whole.add(at);
    const wrong: Failure[] = [...(stray > 0 ? ['stray-part' as const] : []), ...(nameRight(at, frame) ? [] : ['name' as const])];
    if (wrong.length > 0) failures.set(at, wrong);
  });
  const used = new Set(all.values());
  return { found, junk: frames.flatMap((_, index) => (used.has(index) ? [] : [index])), lookAlikes, failures, whole };
}
