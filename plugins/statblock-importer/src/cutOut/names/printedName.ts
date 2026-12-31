import { rectCentre, unionRect } from '../../geometry/rect';
import type { FigurePage, PrintedLine } from './figurePrint';

const MAX_NAME = 55;
const SMALL = /^(?:a|an|and|as|at|by|for|from|in|of|on|or|the|to|with)$/i;
const FURNITURE = /^(?:art(?:work)?|artist|illustrat(?:ions?|ed|or)|drawn|painted|by|chapter|appendix|part|page|figure|conclusion|table of contents)\b/i;

function capitalise(word: string): string {
  return word.toLowerCase().replace(/(^|[-‐‑–—])(\p{L})/gu, (_match, prefix: string, letter: string) => prefix + letter.toUpperCase())
    .replace(/^O(['’])(\p{Ll})/u, (_match, quote: string, letter: string) => 'O' + quote + letter.toUpperCase());
}

/** Sentence fragments, credits and numbers are safer left unnamed. Keep deliberate mixed case and punctuation. */
export function printedName(text: string): string | null {
  const clean = text.normalize('NFKC').replace(/\s+/gu, ' ').trim();
  if (clean.length > MAX_NAME || !/^\p{L}[\p{L}\p{M} ’'‐‑–—-]*\p{L}$/u.test(clean) || FURNITURE.test(clean)) return null;
  // Parts between several dashes are a creature's kind, mind and leanings, printed under its name.
  if ((clean.match(/[–—]/gu) ?? []).length > 1) return null;
  const words = clean.split(' ');
  if (words.length > 6 || !/\p{L}{3}/u.test(clean) || SMALL.test(words.at(-1)!) || /^\p{Ll}/u.test(clean)) return null;
  if (words.some((word) => !SMALL.test(word) && (/^\p{Ll}/u.test(word) || word.length < 2))) return null;
  return words.map((word, i) => {
    if (i && SMALL.test(word)) return word.toLowerCase();
    return /\p{Ll}/u.test(word) ? word : capitalise(word);
  }).join(' ');
}

function continuation(first: PrintedLine, second: PrintedLine): boolean {
  if (/^\p{Lu}+$/u.test(first.text.replace(/\s/g, '')) && /\p{Ll}/u.test(second.text) && !/[-‐\u00ad]$/u.test(first.text)) return false;
  const dy = second.rect[1] - first.rect[1];
  if (dy < first.size * 0.6 || dy > first.size * 1.65 || Math.abs(second.size - first.size) > first.size * 0.1) return false;
  return Math.min(Math.abs(first.rect[0] - second.rect[0]), Math.abs(first.rect[2] - second.rect[2]),
    Math.abs(rectCentre(first.rect)[0] - rectCentre(second.rect)[0])) < first.size;
}

/** Join before checking for sentences, so the first line of a long caption cannot pass as a name on its own. */
function unwrapped(lines: readonly PrintedLine[]): PrintedLine[] {
  const out: PrintedLine[] = [];
  const previous = new Map<string, number[]>();
  for (const line of lines) {
    const near = (previous.get(line.font) ?? []).filter((i) => out[i]!.rect[1] > line.rect[1] - line.size * 2);
    const at = near.find((i) => continuation(out[i]!, line));
    if (at === undefined) {
      near.push(out.length);
      out.push(line);
    } else {
      const first = out[at]!;
      const text = /[-‐\u00ad]$/u.test(first.text) ? first.text.slice(0, -1) + line.text : first.text + ' ' + line.text;
      out[at] = { ...line, text: text.slice(0, MAX_NAME + 1), rect: unionRect(first.rect, line.rect) };
    }
    previous.set(line.font, near);
  }
  return out;
}

export interface Candidate extends PrintedLine {
  readonly name: string;
  readonly key: string;
}

export const keyOf = (text: string): string => text.toLowerCase().replace(/[’']/gu, "'").replace(/\s+/gu, ' ').trim();

export function candidates(page: FigurePage): Candidate[] {
  const out: Candidate[] = [];
  const numbers = page.lines.filter((line) => /^\d+$/.test(line.text));
  for (const line of unwrapped(page.lines)) {
    const y = rectCentre(line.rect)[1] / page.height;
    if (y < 0.04 || y > 0.95 || (y > 0.9 && numbers.some((other) => Math.abs(other.rect[1] - line.rect[1]) < line.size))) continue;
    const name = printedName(line.text.replace(/^[._|•]\s*|\s*\|$/gu, ''));
    if (name) out.push({ ...line, name, key: keyOf(name) });
  }
  return out;
}
