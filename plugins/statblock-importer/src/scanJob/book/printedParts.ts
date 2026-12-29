import { containsPoint, rectCentre, unionAll, type Rect } from '../../geometry/rect';
import type { BoxPart } from '../../textReader/teach/boxes/boxTypes';
import type { DraftStatblock } from './bookDraft';
import { boxesOf } from './ground';

/** The parts of a statblock as its print is shown: a frame drawn through a letter still shows every word that was read in it. Pure. */
export function printedParts(statblock: Pick<DraftStatblock, 'page' | 'rect' | 'continuation' | 'furtherParts' | 'regions' | 'regionsBeyond'>): BoxPart[] {
  return boxesOf(statblock).parts.map(({ page, rect }) => {
    const regions = page === statblock.page ? statblock.regions : statblock.regionsBeyond?.[page];
    const read = Object.values(regions ?? {}).flat().filter((words) => containsPoint(rect, ...rectCentre(words)));
    const whole: Rect = unionAll([rect, ...read]) ?? rect;
    return { page, rect: whole };
  });
}
