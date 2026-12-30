import type { BookLine } from '../../../detect/detectTypes';
import { normKey } from '../../../detect/textNorm';
import { LARGER_LINE_PT } from '../../../rules/thresholds';
import { kinOf } from './boxKin';
import { isHeading, labelsUnder, mayName, nearestHeadings, PARAGRAPH, SHARED, styleOf } from './boxStart';
import type { BoxBook } from './boxTypes';

/**
 * The stats of a statblock whose box holds its name alone, or its name and description: books set them
 * further down, beside the art, in the next column or on the next page. They are looked for in
 * reading order, up to the next name, and only where the Book's other names in that style have
 * stats under them as well. Pure.
 */

/** Lines a description runs at most before its stats. */
const FAR_STATS = 45;
/** Lines without labels between two of its stat lines at most. */
const BETWEEN = 8;
/** Share of the other names in the style that must have such stats. */
const MOST = 0.5;

function shares(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  return [...a].filter((label) => b.has(label)).length;
}

/** Under this heading the same stat line opens again before the next heading of its kind: it heads a list of statblocks, and is none's name. */
function headsList(book: BoxBook, name: BookLine): boolean {
  let opening: ReadonlySet<string> | null = null;
  for (let at = name.index + 1; at <= name.index + FAR_STATS; at++) {
    const line = book.lines[at];
    if (!line || line.page > name.page + 1 || endsIt(book, name, line)) return false;
    const labels = new Set(book.labels[at] ?? []);
    if (!opening) opening = labels.size >= SHARED ? labels : null;
    else if (shares(opening, labels) >= Math.max(SHARED, opening.size / 2)) return true;
  }
  return false;
}

/** The names in this style have stats under them, with labels this one has under it too. */
function statsFollow(book: BoxBook, name: BookLine): boolean {
  const mine = labelsUnder(book, name, FAR_STATS);
  if (mine.size < SHARED || !mayName(book, name) || headsList(book, name)) return false;
  const others = nearestHeadings(book, name).filter((other) => mayName(book, other));
  return others.length > 0 && others.filter((other) => shares(mine, labelsUnder(book, other, FAR_STATS)) >= SHARED).length >= MOST * others.length;
}

/** The next name or larger heading ends the search. */
function endsIt(book: BoxBook, name: BookLine, line: BookLine): boolean {
  return (styleOf(line) === styleOf(name) || line.size > name.size + LARGER_LINE_PT) && mayName(book, line);
}

/** The box stops short when it lacks this share of the labels most of its kin hold, and at least two. */
const SHORT = 0.4;

/** This share of the kin holding as few labels makes a short statblock an ordinary one. */
const SOME = 0.15;

/** The statblock named by `name` holds, in `own`, about all the labels its kin nearly always print. */
export function complete(book: BoxBook, name: BookLine, own: readonly BookLine[]): boolean {
  const held = new Set(own.flatMap((line) => book.labels[line.index] ?? []));
  if (held.size === 0) return false;
  const { typical, shares: others } = kinOf(book, name, FAR_STATS);
  const missing = [...typical].filter((label) => !held.has(label)).length;
  if (missing < Math.max(SHARED, SHORT * typical.size)) return true;
  // A book has its short statblocks: one that lacks no more than some of its kin do may be whole.
  const share = 1 - missing / typical.size;
  return others.filter((other) => other <= share).length >= SOME * others.length;
}

/** Rows at the top of a box a name may stand in. */
const HEAD = 4;

/** The line opens with one of its labels, or is a heading the Book prints again and again: words no creature is named by. */
function opensStats(book: BoxBook, line: BookLine): boolean {
  const text = normKey(line.text);
  return (book.labels[line.index] ?? []).some((label) => text === label || text.startsWith(`${label} `)) || (isHeading(book, line) && !mayName(book, line));
}

/**
 * The lines over a box that holds stats but no name, from the name they belong to: the nearest heading
 * before them in reading order that heads such stats throughout the Book. None where the box's own head
 * reads as a name, or that heading has its stats already.
 */
export function headOf(book: BoxBook, own: readonly BookLine[]): BookLine[] {
  const from = own[0];
  const labels = new Set(own.flatMap((line) => book.labels[line.index] ?? []));
  if (!from || labels.size < SHARED || !opensStats(book, from) || own.slice(0, HEAD).some((line) => mayName(book, line))) return [];
  const between: BookLine[] = [];
  for (let at = from.index - 1; at >= Math.max(0, from.index - FAR_STATS); at--) {
    const line = book.lines[at];
    if (!line || line.page < from.page - 1) break;
    if (!line.text.trim()) continue;
    // A statblock prints a stat once: the same label over the box is another statblock's.
    if ((book.labels[at] ?? []).some((label) => labels.has(label))) return [];
    between.unshift(line);
    if (mayName(book, line) && statsFollow(book, line)) return shares(labels, labelsUnder(book, line, FAR_STATS)) >= SHARED ? between : [];
  }
  return [];
}

/** The lines after `own` that belong to the statblock named by `name`: its description and its stats; none where no stats follow. */
export function runOn(book: BoxBook, name: BookLine, own: readonly BookLine[]): BookLine[] {
  if (!statsFollow(book, name)) return [];
  const kin = kinOf(book, name, FAR_STATS);
  const held = new Set(own.flatMap((line) => book.labels[line.index] ?? []));
  const last = Math.max(...own.map((line) => line.index));
  const lacks = (line: BookLine): boolean => (book.labels[line.index] ?? []).some((label) => kin.typical.has(label) && !held.has(label));
  const labelled = (line: BookLine): boolean => (book.labels[line.index] ?? []).length > 0;
  const lines: BookLine[] = [];
  const styles = new Set<string>();
  let kept = 0;
  let stats = false;
  const reach = held.size > 0 ? BETWEEN : FAR_STATS;
  for (let at = last + 1; at < book.lines.length; at++) {
    const line = book.lines[at];
    if (!line || line.page > name.page + 1 || endsIt(book, name, line)) break;
    if (!line.text.trim()) continue;
    const above = lines[lines.length - 1];
    const broken = !above || above.page !== line.page || line.bbox[1] < above.bbox[1] - above.size || line.bbox[1] - above.bbox[3] > PARAGRAPH * line.size;
    lines.push(line);
    const fits = (stats ? labelled(line) : lacks(line)) || (stats && kept === lines.length - 1 && (!broken || kin.afterGap.has(styleOf(line)) || styles.has(styleOf(line))));
    stats ||= lacks(line);
    if (fits) {
      kept = lines.length;
      styles.add(styleOf(line));
    } else if (lines.length - kept > (stats ? BETWEEN : reach)) break;
  }
  return stats ? lines.slice(0, kept) : [];
}
