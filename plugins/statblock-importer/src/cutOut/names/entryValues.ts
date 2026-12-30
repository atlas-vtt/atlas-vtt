import { rectCentre } from '../../geometry/rect';
import { pageBodySize } from '../../read/headingDetect';
import type { FigurePage, PrintedLine } from './figurePrint';
import { candidates, keyOf, type Candidate } from './printedName';

interface Row {
  x: number;
  y: number;
  labels: string[];
  marked: boolean;
}

// A value follows a short label. Bare columns of numbers and numbered results in roll tables do not qualify.
const PAIR = /(?:^|[|,;]\s*|(?<=\d) +)(\p{Lu}[\p{L}-]*(?: \p{L}+){0,2})(?::\s*| +)[+−-]?\d+(?:[dD]\d+)?(?![\d\p{L}])/gu;
const ROLL = /\b\d*d\d+\b|[+−-]\s*\d+/i;

function values(line: PrintedLine, next: PrintedLine | undefined): Row | null {
  let text = line.text;
  // Some fonts split the bold label and its value into separate spans on the same baseline.
  if (next && /^\d/.test(next.text) && !/\d/.test(text) && Math.abs(line.rect[1] - next.rect[1]) < line.size
    && next.rect[0] - line.rect[2] < Math.max(next.size * 3, 6) && next.rect[0] >= line.rect[2]) text += ' ' + next.text;
  if (!/^\p{Lu}/u.test(text) || !/\d/.test(text)) return null;
  const pairs = Array.from(text.matchAll(PAIR));
  const labels = pairs.map((match) => match[1]!);
  if (!labels.length) return null;
  // A unit after every amount is typical of a price list.
  const units = pairs.map((match) => text.slice(match.index + match[0].length).match(/^ +(\p{Ll}+)\b/u)?.[1]);
  if (units.length > 1 && units.every(Boolean)) return null;
  const marked = ROLL.test(text) || labels.length > 1 || (!units[0] && labels.some((label) => /^\p{Lu}{2,4}$/u.test(label)));
  return { x: line.rect[0], y: line.rect[1], labels, marked };
}

function supported(title: Candidate, headings: Candidate[], rows: Row[], page: FigurePage): boolean {
  const [x, y] = title.rect;
  // A large centred title can introduce a block starting in the left column.
  const centred = title.size > page.height * 0.035 && Math.abs(rectCentre(title.rect)[0] - page.width / 2) < page.width * 0.1;
  const inColumn = (left: number): boolean => Math.abs(left - x) < page.width * 0.19 || (centred && left < page.width / 2);
  let end = y + page.height * 0.2;
  for (const peer of headings) {
    if (peer.size >= title.size * 0.95 && inColumn(peer.rect[0]) && peer.rect[1] > y + title.size / 2) end = Math.min(end, peer.rect[1]);
  }
  const lines = rows.filter((row) => row.y > y && row.y < end && inColumn(row.x));
  // Three different attributes in a few lines, with a die, modifier, abbreviation or combined row.
  // A list of names followed by prices has the density but lacks that second signal.
  for (const first of lines) {
    const group = lines.filter((row) => row.y >= first.y && row.y < first.y + page.height * 0.06);
    if (group.some((row) => row.marked) && new Set(group.flatMap((row) => row.labels)).size >= 3) return true;
  }
  return false;
}

function heading(line: Candidate, body: number, page: FigurePage): boolean {
  if (line.size >= body * 1.3) return true;
  // A hidden or poorly scaled text layer can report capitals at the same size as prose.
  return (page.scanned || body > page.height * 0.03) && line.size >= body * 0.95 && line.text === line.text.toUpperCase();
}

export function printOf(page: FigurePage): { body: number; list: Candidate[]; entries: Candidate[] } {
  const body = pageBodySize(page.lines);
  const list = candidates(page);
  if (list.length > 64) return { body, list: [], entries: [] };
  const headings = list.filter((line) => heading(line, body, page));
  const rows = page.lines.flatMap((line, i) => {
    const row = values(line, page.lines[i + 1]);
    return row ? [row] : [];
  });
  const entries = headings.filter((line) => {
    // A row of peers is a table header. OCR spellings need an independent occurrence.
    if (headings.filter((peer) => Math.abs(peer.rect[1] - line.rect[1]) < line.size / 2 && peer.font === line.font).length >= 4) return false;
    if (!supported(line, headings, rows, page)) return false;
    const letters = line.key.replaceAll(' ', '');
    return !page.scanned || page.lines.some((peer) => peer.rect[1] !== line.rect[1] && keyOf(peer.text).replaceAll(' ', '').includes(letters));
  });
  return { body, list, entries };
}
