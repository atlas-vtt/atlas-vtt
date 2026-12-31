import type { BookLine } from '../../detect/detectTypes';
import { plainDoubt } from '../../scanJob/doubtKind';
import type { ReadStatblock } from '../../scanJob/scanJobTypes';
import { inside } from '../teach/boxes/boxedRecords';
import type { BoxedStatblock, BoxPart } from '../teach/boxes/boxTypes';
import { pageLines } from '../teach/boxes/pageLines';
import { readThreeActions } from './readThreeActions';
import { KIND_AND_LEVEL } from './statblockHead';

/** A statblock of the three-action grammar in a frame on the pages: what stands in the frame is read, whatever detection made of the ground. Pure. */

/** Lines whose middles are this close (share of the line's height) stand in one row. */
const ONE_ROW = 0.5;

/** The lines in `part` from top to bottom and in a row from left to right: beside a picture the Book's own order may jump. */
function readingOrder(lines: readonly BookLine[], part: BoxPart): BookLine[] {
  const own = pageLines(lines, part.page).filter((line) => line.text.trim() !== '' && inside(line, part)).sort((a, b) => a.bbox[1] - b.bbox[1]);
  const rows: BookLine[][] = [];
  for (const line of own) {
    const row = rows[rows.length - 1];
    const first = row?.[0];
    if (first && line.bbox[1] - first.bbox[1] < ONE_ROW * (first.bbox[3] - first.bbox[1])) row.push(line);
    else rows.push([line]);
  }
  return rows.flatMap((row) => row.sort((a, b) => a.bbox[0] - b.bbox[0]));
}

/** The statblock in `frame`, its values keyed for the template it names; `null` where the frame holds none of this grammar. */
export function grammarStatblock(lines: readonly BookLine[], { parts }: BoxedStatblock): (Omit<ReadStatblock, 'id' | 'page' | 'rect'> & { readonly templateId: string }) | null {
  const [first] = parts;
  if (!first) return null;
  const all = parts.flatMap((part) => readingOrder(lines, part));
  // A second name with its level under the first statblock's items is another statblock's.
  const names = all.flatMap(({ text }, at) => (KIND_AND_LEVEL.test(text.trim()) ? [at] : []));
  const another = names.find((at) => at > (names[0] ?? 0) + 1);
  const read = readThreeActions(all.slice(0, another));
  if (!read) return null;
  const { template, fields, doubts, regions } = read;
  const own = regions(first.page);
  const beyond = [...new Set(parts.map(({ page }) => page))].flatMap((page) => {
    const there = page === first.page ? undefined : regions(page);
    return there ? [[page, there] as const] : [];
  });
  return {
    fields, doubts: another === undefined ? doubts : [plainDoubt('box-of-two'), ...doubts], templateId: template,
    ...(own ? { regions: own } : {}), ...(beyond.length > 0 ? { regionsBeyond: Object.fromEntries(beyond) } : {}),
  };
}
