import { overlapArea, rectArea } from '../../src/geometry/rect';
import type { BoxedStatblock, BoxPart } from '../../src/textReader/teach/boxes/boxTypes';

/**
 * When a box teach candidate is a statblock of the truth. Both are boxes per page and column. A
 * candidate is the statblock when it covers the same ground (IoU of all parts taken together at
 * least `MATCH_IOU`) and covers each part of the truth by at least `PART_COVER` of the part: a split
 * statblock found without its continuation is not found, however small the continuation. How the
 * two sides cut a statblock into parts does not count, only the ground they cover. Candidates and
 * truths are paired one to one, the pairs with the most shared ground first. The harness's own
 * code, so a learner cannot move what counts as found.
 */

/**
 * The usual bar for a box found (PASCAL VOC). The truth's boxes and the boxes of the records they
 * pair with agree far above it, while the nearest other record stays below it (the harness prints both).
 */
export const MATCH_IOU = 0.5;
/** Each part of the truth is at least half covered. */
export const PART_COVER = 0.5;

function area(statblock: BoxedStatblock): number {
  return statblock.parts.reduce((sum, part) => sum + rectArea(part.rect), 0);
}

function shared(a: BoxedStatblock, part: BoxPart): number {
  return a.parts.reduce((sum, own) => sum + (own.page === part.page ? overlapArea(own.rect, part.rect) : 0), 0);
}

/** Shared ground over the ground of both, all parts taken together. */
export function groundIou(a: BoxedStatblock, b: BoxedStatblock): number {
  const both = b.parts.reduce((sum, part) => sum + shared(a, part), 0);
  const all = area(a) + area(b) - both;
  return all > 0 ? both / all : 0;
}

/** The share of a part of the truth the candidate covers. */
export function partCover(candidate: BoxedStatblock, part: BoxPart): number {
  const whole = rectArea(part.rect);
  return whole > 0 ? Math.min(1, shared(candidate, part) / whole) : 0;
}

export function matches(candidate: BoxedStatblock, truth: BoxedStatblock): boolean {
  return groundIou(candidate, truth) >= MATCH_IOU && truth.parts.every((part) => partCover(candidate, part) >= PART_COVER);
}

/** Each truth found, by its index, and the candidate that found it. */
export function assign(candidates: readonly BoxedStatblock[], truths: readonly BoxedStatblock[]): Map<number, number> {
  const onPage = new Map<number, number[]>();
  candidates.forEach((candidate, index) => {
    for (const page of new Set(candidate.parts.map((part) => part.page))) onPage.set(page, [...(onPage.get(page) ?? []), index]);
  });
  const pairs: { truth: number; candidate: number; iou: number }[] = [];
  truths.forEach((truth, at) => {
    const near = new Set(truth.parts.flatMap((part) => onPage.get(part.page) ?? []));
    for (const index of near) {
      const candidate = candidates[index];
      if (candidate && matches(candidate, truth)) pairs.push({ truth: at, candidate: index, iou: groundIou(candidate, truth) });
    }
  });
  pairs.sort((a, b) => b.iou - a.iou || a.truth - b.truth || a.candidate - b.candidate);
  const found = new Map<number, number>();
  const taken = new Set<number>();
  for (const pair of pairs) {
    if (found.has(pair.truth) || taken.has(pair.candidate)) continue;
    found.set(pair.truth, pair.candidate);
    taken.add(pair.candidate);
  }
  return found;
}
