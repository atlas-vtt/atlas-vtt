import type { BookLine } from '../../detect/detectTypes';
import { isCaps } from '../../normalise/styleTable';
import { printed } from '../../detect/textNorm';

/**
 * Chips (§6.5, PF2e traits): a line of two or more short spans in capitals, each set apart from the
 * next by at least an em (or each in its own box), is one list value, not running text.
 */

const MAX_CHIP_CHARS = 20;
const CHIP_GAP_EM = 1;

export function chipsOf(line: Pick<BookLine, 'spans'>): string[] | null {
  const spans = line.spans.filter((span) => !span.symbol && span.text.trim());
  if (spans.length < 2) return null;
  for (let i = 0; i < spans.length; i++) {
    const span = spans[i];
    const next = spans[i + 1];
    if (!span || !isCaps(span.text) || span.text.trim().length > MAX_CHIP_CHARS) return null;
    if (next && next.bbox[0] - span.bbox[2] < CHIP_GAP_EM * span.size) return null;
  }
  return spans.map((span) => printed(span.text));
}
