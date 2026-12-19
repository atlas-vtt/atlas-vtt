import { containsPoint, rectCentre, unionAll, type Rect } from '../../../geometry/rect';
import type { FieldValue } from '../../../atlasModel/statblocks/model/templateTypes';
import type { LayerLine } from '../../../scan/scanTypes';
import type { BoxPart } from '../../../textReader/teach/boxes/boxTypes';
import { draggedText } from '../../../textReader/teach/fixes/draggedWords';
import type { DraggedWord } from '../../../textReader/teach/fixes/fixTypes';
import { textOf } from './fieldValues';

/**
 * Pointing at the words a value stands in: a drag takes the whole words of the page's text layer it touches across
 * their middles, or the one word it lies inside; over several lines, every word read from the first it takes to the last, as a
 * value set on two lines runs. What it took is shown as it will be written (lit words, their text without a separator
 * after them, `draggedText`), and the words themselves are handed to the learner. The words of each line make one
 * part, the box of the words taken on it: a box over several lines would hold words the drag never touched. Pure.
 */

export interface PageWord {
  readonly text: string;
  readonly rect: Rect;
  /** The line of the page it stands on, in the layer's order. */
  readonly line: number;
}

export interface Pointed {
  readonly words: readonly DraggedWord[];
  readonly text: string;
  readonly parts: readonly BoxPart[];
}

/** A drag takes a word whose middle it covers across at least this much of the word's height: lines set close reach a point into each other. */
const ACROSS = 0.2;

export function pageWords(lines: readonly LayerLine[]): PageWord[] {
  return lines.flatMap((line, at) => line.words.filter((word) => word.text.trim() !== '').map((word) => ({ text: word.text, rect: [word.x0, word.top, word.x1, word.bottom] as const, line: at })));
}

export function pointedWords(words: readonly PageWord[], page: number, drag: Rect): Pointed {
  // A drag a few points across its short way and several times as long, along a line of words or down a column of lines,
  // is thin: it takes the words whose middle it crosses along its length, asking no share of their height or width.
  const [width, height] = [drag[2] - drag[0], drag[3] - drag[1]];
  const [short, long] = [Math.min(width, height), Math.max(width, height)];
  const thin = short <= 4 && long >= 3 * short;
  const [x, y] = rectCentre(drag);
  const takes = (rect: Rect): boolean => {
    const [middleX, middleY] = rectCentre(rect);
    if (thin && width >= height) return middleX >= drag[0] && middleX <= drag[2] && rect[1] <= y && rect[3] >= y;
    if (thin) return middleY >= drag[1] && middleY <= drag[3] && rect[0] <= x && rect[2] >= x;
    const over = Math.min(rect[3], drag[3]) - Math.max(rect[1], drag[1]);
    return middleX >= drag[0] && middleX <= drag[2] && over >= ACROSS * (rect[3] - rect[1]);
  };
  const covered = words.flatMap((word, at) => (takes(word.rect) ? [at] : []));
  // A click takes the word it lies in.
  const touched = covered.length > 0 || thin ? covered : words.flatMap((word, at) => (containsPoint(word.rect, x, y) ? [at] : []));
  const first = words[touched[0] ?? -1];
  const last = words[touched.at(-1) ?? -1];
  // Over several lines the words run as they are read, from the first touched to the last: a value set on two lines, so
  // the last stands below the first. A line set over the first word's (a recogniser's own line for a fraction's lower
  // figure) is not the next.
  const flows = first !== undefined && last !== undefined && first.line !== last.line && (last.rect[1] + last.rect[3]) / 2 > first.rect[3];
  const taken = flows ? words.slice(touched[0], (touched.at(-1) ?? 0) + 1) : touched.flatMap((at) => words[at] ?? []);
  // That figure is read a second time inside the fraction's own word: a word of another line lying whole inside a word
  // taken, whose text that word's ends with, is not taken.
  const within = (inner: Rect, outer: Rect): boolean => inner[0] >= outer[0] && inner[1] >= outer[1] && inner[2] <= outer[2] && inner[3] <= outer[3];
  const inner = (word: PageWord): boolean => taken.some((other) => other.line !== word.line && other.text.length > word.text.length && other.text.endsWith(word.text) && within(word.rect, other.rect));
  return pointedOf(taken.filter((word) => !inner(word)), page);
}

const fold = (word: string): string => word.toLocaleLowerCase().replace(/[.,;:]+$/, '');

/**
 * The words taken without the field's label they open with, which a drag over a value often touches too, or the last
 * words of that label, which a book prints for it ("Immunities" for "Damage Immunities"); the words as taken where
 * nothing else is left.
 */
export function withoutLabel(pointed: Pointed, page: number, label: string | undefined): Pointed {
  const said = (label ?? '').split(/\s+/).filter((word) => word !== '').map(fold);
  const opens = (words: readonly string[]): boolean => words.every((word, at) => pointed.words[at] !== undefined && fold(pointed.words[at]?.text ?? '') === word);
  const printed = said.map((_word, from) => said.slice(from)).find(opens)?.length ?? 0;
  return printed > 0 && pointed.words.length > printed ? pointedOf(pointed.words.slice(printed), page) : pointed;
}

function pointedOf(taken: readonly PageWord[], page: number): Pointed {
  const words = taken.map((word) => ({ ...word, page }));
  const lines = new Map<number, PageWord[]>();
  for (const word of taken) lines.set(word.line, [...(lines.get(word.line) ?? []), word]);
  const parts = [...lines.values()].flatMap((line) => {
    const box = unionAll(line.map((word) => word.rect));
    return box ? [{ page, rect: box }] : [];
  });
  return { words, text: draggedText(words), parts };
}

/**
 * What a pointing's chip shows: where the words taken are those of the place the value was read from (`place`, lit on
 * the page), word for word, the value read there (`read`), as the learner then writes it (`selectedValue`); else their text.
 */
export function chipText(pointed: Pointed, words: readonly PageWord[], place: readonly Rect[] | null, read: FieldValue | undefined): string {
  if (!place || read === undefined) return pointed.text;
  const placed = words.filter((word) => place.some((rect) => containsPoint(rect, ...rectCentre(word.rect))));
  const same = placed.length > 0 && placed.length === pointed.words.length && placed.every((word, at) => word.text === pointed.words[at]?.text && word.line === pointed.words[at]?.line);
  return same ? textOf(read) : pointed.text;
}

/** The words lie inside the statblock's parts on their page: their middles do. */
export function insideStatblock(pointed: Pointed, parts: readonly BoxPart[]): boolean {
  return pointed.parts.every((part) => {
    const [x, y] = rectCentre(part.rect);
    return parts.some((own) => own.page === part.page && containsPoint(own.rect, x, y));
  });
}

/** Where a typed value stands among the statblock's own words: the words it is, where it stands there exactly once; `null` elsewhere. */
export function onlyPlace(words: readonly PageWord[], page: number, parts: readonly BoxPart[], text: string): Pointed | null {
  const wanted = text.split(/\s+/).filter((word) => word !== '');
  if (wanted.length === 0) return null;
  const own = words.filter((word) => {
    const [x, y] = rectCentre(word.rect);
    return parts.some((part) => part.page === page && containsPoint(part.rect, x, y));
  });
  const starts = own.flatMap((_word, at) => (wanted.every((word, offset) => own[at + offset] !== undefined && fold(own[at + offset]?.text ?? '') === fold(word)) ? [at] : []));
  const [start] = starts;
  if (starts.length !== 1 || start === undefined) return null;
  const taken = own.slice(start, start + wanted.length);
  const box = unionAll(taken.map((word) => word.rect));
  return box ? pointedWords(taken, page, box) : null;
}
