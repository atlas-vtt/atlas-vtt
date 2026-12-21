import type { BookLine } from '../../detect/detectTypes';
import { inkOf, styledRuns } from '../../detect/labelCandidates';
import { normKey } from '../../detect/textNorm';
import { oneRunMetric } from './propertyCells';
import type { ReadingRules } from './readingTypes';

/** An ink names the record's labels once this many of its runs are recurring labels: a stat line's worth, not one emphasised word. */
const OWN_INK_RUNS = 2;

/**
 * The rules one record is read by: the book's, with every ink the record sets a stat line's worth
 * of recurring labels in. The book's label inks are counted over the records detection found, each
 * label for its most common ink, so a statblock set in a colour of its own (one printed over art, a
 * kind of its own in an adventure) or of a kind detection never found has its labels in no known
 * ink; then its styled weapon and armour names run on into the value before them, or its stat line
 * is not read at all. That holds as well where a few of its words happen to stand in a known label
 * ink (a keyword in bold inside its rules text) while its stat lines use another. A recurring
 * label set in one run with its value ("hP 8") counts in that run's ink.
 */
export function withRecordInks(rules: ReadingRules, lines: readonly BookLine[]): ReadingRules {
  const runs = lines.flatMap((line) => [
    ...styledRuns(line).filter((run) => rules.labels.has(run.key)).map((run) => ({ ink: run.ink, colon: /:\s*$/.test(line.spans[run.index]?.text ?? '') || /^\s*:/.test(line.spans[run.index + 1]?.text ?? '') })),
    ...line.spans.filter((span) => !span.symbol && rules.labels.has(normKey(oneRunMetric(span.text.trim())?.printed ?? ''))).map((span) => ({ ink: inkOf(span), colon: false })),
  ]);
  // Beside a known label ink, a run of another ink names a label only with its colon: a styled run
  // in running text may open with a word a label of the book also is ("The", "A").
  const known = runs.some((run) => rules.labelInks.has(run.ink));
  const counts = new Map<string, number>();
  for (const run of runs) if (!rules.labelInks.has(run.ink) && (run.colon || !known)) counts.set(run.ink, (counts.get(run.ink) ?? 0) + 1);
  const own = [...counts].filter(([, count]) => count >= OWN_INK_RUNS).map(([ink]) => ink);
  return own.length ? { ...rules, labelInks: new Set([...rules.labelInks, ...own]) } : rules;
}
