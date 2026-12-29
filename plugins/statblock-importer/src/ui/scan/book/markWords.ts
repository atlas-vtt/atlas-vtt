import { containsPoint, rectCentre, unionAll, type Rect } from '../../../geometry/rect';
import type { PrintedPlace } from '../../../bookSchema/schemaTypes';
import type { Said } from '../../../ownSchema/bookCorrection';
import type { DraftStatblock } from '../../../scanJob/book/bookDraft';
import { boxesOf } from '../../../scanJob/book/ground';
import { placesAt } from '../../../scanJob/fieldRegions';
import type { DraggedWord } from '../../../textReader/teach/fixes/fixTypes';
import { pointedWords, type PageWord } from './pointWords';

/**
 * Words marked on the page of a statblock, by a drag over them or a click on their line of the sheet, for the user to say
 * what they are. Pure.
 */

/** What a mark can be said to be. */
export type MarkKind = 'name' | 'value' | 'entry' | 'joined' | 'printed';

export interface Mark {
  readonly statblockId: string;
  readonly page: number;
  /** Its words' lines on the page. */
  readonly rects: readonly Rect[];
}

/** The words of `words` that stand in the statblock, in the page's order. */
export function wordsInside(words: readonly PageWord[], page: number, statblock: Pick<DraftStatblock, 'page' | 'rect' | 'continuation' | 'furtherParts'>): PageWord[] {
  const parts = boxesOf(statblock).parts.filter((part) => part.page === page);
  return words.filter((word) => parts.some((part) => containsPoint(part.rect, ...rectCentre(word.rect))));
}

const linesOf = (words: readonly PageWord[]): Rect[] => [...Map.groupBy(words, (word) => word.line).values()].flatMap((line) => {
  const box = unionAll(line.map((word) => word.rect));
  return box ? [box] : [];
});

/** From this gap on, in heights of the line, words of one line stand in columns of their own. */
const COLUMN_GAP = 1.2;

/**
 * The words a drag over the statblock takes: as they are read, but without the pieces of its lines that stand in another
 * column than the drag, where the page's own lines run across the columns, nor words over or under the drag, which a page
 * that holds its words in no order may have between those it touches.
 */
export function draggedOver(words: readonly PageWord[], page: number, statblock: DraftStatblock, drag: Rect): DraggedWord[] {
  const taken = pointedWords(wordsInside(words, page, statblock), page, drag).words.filter(({ rect }) => Math.min(rect[3], drag[3]) - Math.max(rect[1], drag[1]) > 0);
  return [...Map.groupBy(taken, (word) => word.line).values()].flatMap((line) => {
    const pieces: DraggedWord[][] = [];
    for (const word of line) {
      const last = pieces.at(-1)?.at(-1);
      const apart = last === undefined || word.rect[0] - last.rect[2] > COLUMN_GAP * (word.rect[3] - word.rect[1]) || word.rect[0] < last.rect[0];
      if (apart) pieces.push([word]);
      else pieces.at(-1)?.push(word);
    }
    return pieces.filter((piece) => piece.some((word) => word.rect[0] < drag[2] && word.rect[2] > drag[0])).flat();
  });
}

/** What a drag over the statblock marks; `null` where it touches none of its words. */
export function markOver(words: readonly PageWord[], page: number, statblock: DraftStatblock, drag: Rect): Mark | null {
  const rects = linesOf(draggedOver(words, page, statblock, drag));
  return rects.length === 0 ? null : { statblockId: statblock.id, page, rects };
}

/** The words a line of the sheet was read from, on the first page in view that holds any; `null` where none does. */
export function markOfLine(statblock: DraftStatblock, key: string, inView: readonly number[]): Mark | null {
  for (const page of inView) {
    const rects = placesAt(statblock, key, page);
    if (rects) return { statblockId: statblock.id, page, rects };
  }
  return null;
}

/** The words of the page a mark covers. */
export function markedOn(words: readonly PageWord[], { rects }: Pick<Mark, 'rects'>): PageWord[] {
  return words.filter((word) => rects.some((rect) => containsPoint(rect, ...rectCentre(word.rect))));
}

/** A label is a few words: more before a value are a sentence. */
const LABEL_WORDS = 5;
const stops = (text: string): boolean => /[.;,]$/.test(text) || /\d/.test(text);

const isLabel = (words: readonly PageWord[]): boolean => words.length > 0 && words.length <= LABEL_WORDS && /^\p{L}/u.test(words[0]?.text ?? '') && !words.some((word) => stops(word.text));

export interface LabelledWords {
  readonly label: readonly PageWord[];
  readonly value: readonly PageWord[];
}

/**
 * Which of the marked words are the value's label: those before its colon or its first number, else, where the mark is the
 * value alone, the words beside it on its line back to the last number or stop; where none stand there, those behind the
 * number ("3 Accuracy"). `known`: the label the sheet has for them.
 */
export function labelIn(marked: readonly PageWord[], around: readonly PageWord[], known: string | null): LabelledWords {
  const fold = (text: string): string => text.toLowerCase().replace(/[.:]$/, '');
  const said = (known ?? '').split(/\s+/).filter(Boolean).map(fold);
  if (said.length > 0 && said.length < marked.length && said.every((word, at) => fold(marked[at]?.text ?? '') === word)) return { label: marked.slice(0, said.length), value: marked.slice(said.length) };
  const colon = marked.findIndex((word) => word.text.endsWith(':'));
  const number = marked.findIndex((word) => /\d/.test(word.text));
  const opens = colon >= 0 ? colon + 1 : number;
  if (opens > 0 && opens <= LABEL_WORDS && opens < marked.length) return { label: marked.slice(0, opens), value: marked.slice(opens) };
  const [first] = marked;
  const line = first ? around.filter((word) => word.line === first.line) : [];
  const before = first ? line.slice(0, Math.max(0, line.findIndex((word) => word === first))) : [];
  const from = before.findLastIndex((word) => stops(word.text)) + 1;
  const named = before.slice(Math.max(from, before.length - LABEL_WORDS));
  if (named.length > 0 || number !== 0) return { label: named, value: marked };
  const rest = marked.slice(1);
  if (rest.length > 0) return isLabel(rest) ? { label: rest, value: marked.slice(0, 1) } : { label: [], value: marked };
  const behind = line.slice(line.findIndex((word) => word === first) + 1);
  const stop = behind.findIndex((word) => stops(word.text));
  const next = behind.slice(0, stop < 0 ? behind.length : stop);
  return { label: isLabel(next) ? next : [], value: marked };
}

export const placeOf = (words: readonly PageWord[], page: number): PrintedPlace => ({ page, rects: linesOf(words) });
export const textOfWords = (words: readonly PageWord[]): string => words.map((word) => word.text).join(' ').replace(/\s*:$/, '');

/** What the user says of the mark: a value goes with its label, as it stands on the page or as typed. */
export function correctionFor(kind: MarkKind, mark: Mark, words: LabelledWords, label: string): Said {
  if (kind !== 'value') return { kind, at: { page: mark.page, rects: mark.rects } };
  const printed = words.label.length > 0 && label.trim() === textOfWords(words.label);
  return { kind, at: placeOf(words.value, mark.page), label: printed ? placeOf(words.label, mark.page) : label.trim() };
}
