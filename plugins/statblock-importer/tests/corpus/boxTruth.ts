import { recordStatblock } from '../../src/textReader/teach/boxes/recordParts';
import { groundIou, matches, partCover } from './boxMatch';
import type { BoxSetup } from './boxSetup';

/**
 * How far the truth's boxes can be trusted, printed with every run: how many statblocks no line
 * named (boxed by the name alone), how many of those paired with a record agree with the record's
 * boxes and how closely, how near the nearest other record comes (it must stay below the match
 * bar), and how many lie inside the frame the truth's maker drew, where one did.
 */

export interface TruthCheck {
  readonly statblocks: number;
  readonly split: number;
  readonly unnamed: number;
  readonly paired: number;
  readonly agree: number;
  readonly medianIou: number;
  readonly nearestMax: number;
  readonly frames: number;
  readonly inFrame: number;
}

/** Each part of the truth this much inside the maker's frame. */
const IN_FRAME = 0.95;

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.floor((sorted.length - 1) / 2)] ?? 0 : 0;
}

export function truthCheck(setup: BoxSetup): TruthCheck {
  const { lines, detection } = setup.book;
  const shapes = detection.records.map((record) => ({ record, shape: recordStatblock(lines, record) }));
  const ious: number[] = [];
  let agree = 0;
  let nearestMax = 0;
  let frames = 0;
  let inFrame = 0;
  for (const truth of setup.truths) {
    const own = setup.recordOf(truth.golden);
    const frame = truth.golden.frame;
    if (frame) {
      frames++;
      if (truth.statblock.parts.every((part) => partCover({ parts: [{ page: truth.golden.page, rect: frame }] }, part) >= IN_FRAME)) inFrame++;
    }
    if (!own) continue;
    for (const { record, shape } of shapes) {
      if (record === own) {
        ious.push(groundIou(shape, truth.statblock));
        if (matches(shape, truth.statblock)) agree++;
      } else if (shape.parts.some((part) => truth.statblock.parts.some((mine) => mine.page === part.page))) {
        nearestMax = Math.max(nearestMax, groundIou(shape, truth.statblock));
      }
    }
  }
  return {
    statblocks: setup.truths.length,
    split: setup.truths.filter((truth) => truth.statblock.parts.length > 1).length,
    unnamed: setup.truths.filter((truth) => truth.unnamed).length,
    paired: ious.length,
    agree,
    medianIou: median(ious),
    nearestMax,
    frames,
    inFrame,
  };
}
