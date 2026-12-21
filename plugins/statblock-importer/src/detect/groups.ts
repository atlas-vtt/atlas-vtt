import { LARGER_LINE_PT } from '../rules/thresholds';
import type { BookLine } from './detectTypes';
import { nameLike } from './nameLines';
import type { RecordStart } from './recordStarts';
import { norm, titleCase } from './textNorm';

/**
 * Groups (§6.3): the nearest earlier heading, larger than the record's name and not a record's own
 * name, within `GROUP_PAGES` pages ("Goblins" over Goblin Boss and Goblin Minion).
 */

const GROUP_PAGES = 4;

export function groupHeads(lines: readonly BookLine[], starts: readonly RecordStart[], labels: readonly (readonly string[])[]): Map<number, string> {
  const names = new Set(starts.flatMap((start) => start.nameLines));
  const out = new Map<number, string>();
  for (const start of starts) {
    const name = lines[start.line];
    if (!name) continue;
    for (let index = start.line - 1; index >= 0; index--) {
      const line = lines[index];
      if (!line || line.page < name.page - GROUP_PAGES) break;
      if (names.has(index) || line.size <= name.size + LARGER_LINE_PT) continue;
      if (!nameLike(lines, line, labels[index] ?? [])) continue;
      out.set(start.line, titleCase(norm(line.text)));
      break;
    }
  }
  return out;
}
