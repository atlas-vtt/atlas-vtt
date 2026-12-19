import { NAME_MAX_CHARS, NAME_MAX_WORDS } from '../rules/thresholds';
import type { BookLine } from './detectTypes';
import { stripBullet } from './labelCandidates';
import { HAS_WORD, NUMBER, wordCount } from './textNorm';

/**
 * Whether a line may be a statblock's name (spikes-reading §2, rule 6): short, its own paragraph,
 * no sentence inside, not ending in punctuation that continues, no labels, not a bullet.
 */

/** A paragraph gap after a name: more than half the line's size. */
const OWN_PARAGRAPH_GAP = 0.5;
/** A wrapped name continues in the same look within this gap (em): −0.6 to 0.8. */
const WRAP_GAP_MIN = -0.6;
const WRAP_GAP_MAX = 0.8;

export function ownParagraph(lines: readonly BookLine[], line: BookLine): boolean {
  const next = lines[line.index + 1];
  if (!next || next.page !== line.page || next.look !== line.look) return true;
  const text = next.text.trim();
  return next.bbox[1] - line.bbox[3] > OWN_PARAGRAPH_GAP * line.size || (/^\p{Lu}/u.test(text) && wordCount(text) <= NAME_MAX_WORDS);
}

/** The last line of a paragraph that started above: a lede's second line is no name. */
export function continuesParagraph(lines: readonly BookLine[], line: BookLine): boolean {
  const previous = lines[line.index - 1];
  if (!previous || !wrapsName(previous, line)) return false;
  const text = previous.text.trim();
  return /[,;]$/.test(text) || (text.length > NAME_MAX_CHARS && !/[.!?]$/.test(text));
}

export function nameLike(lines: readonly BookLine[], line: BookLine, labels: readonly string[]): boolean {
  const text = stripBullet(line.text);
  if (!text || line.bullet || labels.length) return false;
  if (continuesParagraph(lines, line)) return false;
  if (/[a-z]\. [a-z]/.test(text) || (wordCount(text) > 4 && /[a-z]\. [A-Z]/.test(text))) return false;
  if (text.length > NAME_MAX_CHARS || wordCount(text) > NAME_MAX_WORDS || /[.,;:]$/.test(text)) return false;
  if (NUMBER.test(text) || !HAS_WORD.test(text)) return false;
  return ownParagraph(lines, line);
}

/**
 * `line` reads in the flow of `anchor`: same page, and the same column or a line that reaches
 * over the anchor's column (a name centred over two columns).
 */
export function inFlow(anchor: BookLine, line: BookLine): boolean {
  if (anchor.page !== line.page) return false;
  if (anchor.column === line.column) return true;
  return line.bbox[0] < anchor.regionBox[2] && line.bbox[2] > anchor.regionBox[0] && anchor.bbox[0] < line.regionBox[2] && anchor.bbox[2] > line.regionBox[0];
}

/** `below` continues the name of `above`: same look and page, set right under it. */
export function wrapsName(above: BookLine, below: BookLine): boolean {
  if (above.look !== below.look || above.page !== below.page || above.column !== below.column) return false;
  const gap = below.bbox[1] - above.bbox[3];
  return gap >= WRAP_GAP_MIN * below.size && gap < WRAP_GAP_MAX * below.size;
}
