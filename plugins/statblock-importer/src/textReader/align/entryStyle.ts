import type { BookLine, StatRecord } from '../../detect/detectTypes';
import { inkOf } from '../../detect/labelCandidates';
import { normKey, wordCount } from '../../detect/textNorm';
import { NEARLY_ALWAYS } from '../../rules/thresholds';
import { entryKey } from './paragraphs';

/**
 * The entry-name style (spikes-reading §3 rule 2): a styled lead-in ending in "." or ":" that
 * opens a line in nearly all of its occurrences (the SRD's italic "Hit:" also occurs mid-line,
 * so it is not one) and is not a recurring label ("MOVE:").
 */

const MIN_ENTRIES = 3;
const MAX_NAME_WORDS = 8;

export function entryStyle(lines: readonly BookLine[], records: readonly StatRecord[], labels: ReadonlySet<string>): string | null {
  const opening = new Map<string, number>();
  const anywhere = new Map<string, number>();
  for (const record of records) {
    for (const index of record.lines) {
      const visible = (lines[index]?.spans ?? []).filter((span) => span.text.trim() && !span.symbol);
      const last = visible[visible.length - 1];
      visible.forEach((span, at) => {
        const text = span.text.trim();
        if (!/[.:]$/.test(text) || wordCount(text) > MAX_NAME_WORDS || labels.has(normKey(text.replace(/[.:]$/, '')))) return;
        if (!(span.bold || span.italic || (last && inkOf(span) !== inkOf(last))) || visible.length < 2) return;
        const key = entryKey(span);
        anywhere.set(key, (anywhere.get(key) ?? 0) + 1);
        if (at === 0) opening.set(key, (opening.get(key) ?? 0) + 1);
      });
    }
  }
  let best: string | null = null;
  let bestCount = 0;
  for (const [key, count] of opening) {
    if (count >= MIN_ENTRIES && count >= NEARLY_ALWAYS * (anywhere.get(key) ?? 0) && count > bestCount) [best, bestCount] = [key, count];
  }
  return best;
}
