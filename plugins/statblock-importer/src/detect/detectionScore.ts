import type { BookLine } from './detectTypes';

/**
 * A record's detection score with its reasons (§6.3): the mean of four plain facts, none weighed
 * against the others: a box around it, the share of its lines holding labels, how much of its
 * variant's signature it holds, and whether its name style voted for it (pass 1).
 */

const FACTS = 4;

export function scoreRecord(
  lines: readonly BookLine[],
  body: readonly number[],
  boxed: boolean,
  own: ReadonlySet<string>,
  variantSignature: readonly string[],
  pass: 1 | 2,
): { score: number; reasons: string[] } {
  const reasons: string[] = [];
  let score = 0;
  if (boxed) {
    score += 1;
    reasons.push('It sits in a box of its own.');
  }
  const head = body.slice(0, 12);
  const labelled = head.filter((index) => /\S/.test(lines[index]?.text ?? '')).length;
  const share = head.length ? Math.min(1, own.size / Math.max(1, labelled)) : 0;
  score += share;
  reasons.push(`It holds ${own.size} label${own.size === 1 ? '' : 's'} the book repeats.`);
  const held = variantSignature.filter((key) => own.has(key)).length;
  const agreement = variantSignature.length ? held / variantSignature.length : 0;
  score += agreement;
  reasons.push(`It has ${held} of the ${variantSignature.length} labels its kind usually has.`);
  if (pass === 1) score += 1;
  reasons.push(pass === 1 ? 'Its name is set like the names above the other stat lines.' : 'Its name is set like the other names, with labels right below.');
  return { score: Math.round((score / FACTS) * 100) / 100, reasons };
}
