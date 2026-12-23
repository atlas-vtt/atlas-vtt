import type { FieldValue } from '../../../src/atlasModel/statblocks/model/templateTypes';
import type { BookLine } from '../../../src/detect/detectTypes';
import { unionAll, type Rect } from '../../../src/geometry/rect';
import type { ReadStatblock } from '../../../src/scanJob/scanJobTypes';
import type { DraggedWord } from '../../../src/textReader/teach/fixes/fixTypes';
import { pointedWords, withoutLabel, type PageWord, type Pointed } from '../../../src/ui/scan/book/pointWords';
import { lineWords } from '../../support/lineLetters';
import type { TruthStatblock } from './inventedBooks';

/**
 * Where a user drags to fix a value by the place the importer shows for it (`ReadStatblock.regions`, what "Point on
 * page" lights): over exactly that place, or inside it over the one word the value is. The drag goes the way Extract
 * takes one: the words of the page it touches, without the field's label they open with (`pointWords`), handed on as
 * the words themselves. The words are the page's lines cut at their spaces, each character an equal share of its span
 * (`lineWords`), where the learner is told the letters stand too (`ruleRun`): Extract's screen knows the letters' boxes.
 */

/** Values whose place is a table or a list of entries, not words to drag over. */
const NOT_DRAGGED = new Set(['stats', 'saves', 'traits', 'actions', 'bonus_actions', 'reactions', 'legendary_actions']);

export interface Drag {
  readonly key: string;
  readonly words: readonly DraggedWord[];
  /** The box of the words on each line. */
  readonly parts: readonly { readonly page: number; readonly rect: Rect }[];
  /** The value the drag means: the one the importer shows there, the truth's. */
  readonly value: FieldValue;
}

/** The words of a page's lines. */
export function pageWords(lines: readonly BookLine[], page: number): PageWord[] {
  return lines.filter((line) => line.page === page).flatMap(lineWords);
}

const fold = (text: string): string => text.toLocaleLowerCase().replace(/[.,;:]+$/, '');

function drag(words: readonly PageWord[], page: number, rect: Rect, label: string | undefined): Pointed {
  return withoutLabel(pointedWords(words, page, rect), page, label);
}

/**
 * A drag over the words whose middles lie in the spots where the book prints a value, one spot per line, as Extract
 * takes it: the drag ends inside those words, so it takes them and none beside them, without the
 * template's label of the field where they open with it (`withoutLabel`); and the text the words mean, without a
 * separator after them. The page's words stand where the text layer puts them (`pageWords`),
 * which may lie a little apart from where the book drew them.
 */
export function dragOver(words: readonly PageWord[], page: number, spots: readonly Rect[], label?: string): { readonly words: Drag['words']; readonly parts: Drag['parts']; readonly text: string } {
  const taken = spots.map((spot, at) => {
    const inside = words.filter((word) => {
      const [x, y] = [(word.rect[0] + word.rect[2]) / 2, (word.rect[1] + word.rect[3]) / 2];
      return x >= spot[0] && x <= spot[2] && y >= spot[1] && y <= spot[3];
    });
    const box = unionAll(inside.map((word) => word.rect));
    const pointed = box ? pointedWords(words, page, [box[0] + 1, box[1] + 1, box[2] - 1, box[3] - 1]) : null;
    return pointed && at === 0 ? withoutLabel(pointed, page, label) : pointed;
  });
  return { words: taken.flatMap((each) => each?.words ?? []), parts: taken.flatMap((each) => each?.parts ?? []), text: taken.map((each) => each?.text ?? '').join(' ').trim().replace(/[;,]+$/, '') };
}

/** The values a truthful user drags: those the importer reads right, at a place it shows. */
function draggable(statblock: ReadStatblock, truth: TruthStatblock, same: (a: FieldValue | undefined, b: FieldValue | undefined) => boolean): string[] {
  return Object.keys(truth.values).filter((key) => !NOT_DRAGGED.has(key) && (statblock.regions?.[key]?.length ?? 0) > 0 && same(statblock.fields[key], truth.values[key]));
}

/** A drag over exactly the place the importer shows for a value it reads right. */
export function dragsOverShown(statblock: ReadStatblock, truth: TruthStatblock, lines: readonly BookLine[], labels: Readonly<Record<string, string>>, same: (a: FieldValue | undefined, b: FieldValue | undefined) => boolean): Drag[] {
  const words = pageWords(lines, statblock.page);
  return draggable(statblock, truth, same).flatMap((key) => {
    const rect = unionAll(statblock.regions?.[key] ?? []);
    const value = truth.values[key];
    const pointed = rect ? drag(words, statblock.page, rect, labels[key]) : null;
    return pointed && pointed.words.length > 0 && value !== undefined ? [{ key, words: pointed.words, parts: pointed.parts, value }] : [];
  });
}

/** A drag inside the place shown, over the one word a value of one word is, two points within it on every side. */
export function dragsInside(statblock: ReadStatblock, truth: TruthStatblock, lines: readonly BookLine[], labels: Readonly<Record<string, string>>, same: (a: FieldValue | undefined, b: FieldValue | undefined) => boolean): Drag[] {
  const words = pageWords(lines, statblock.page);
  return draggable(statblock, truth, same).flatMap((key) => {
    const value = truth.values[key];
    if ((typeof value !== 'string' && typeof value !== 'number') || /\s/.test(String(value))) return [];
    const shown = statblock.regions?.[key] ?? [];
    const word = words.find((each) => fold(each.text) === fold(String(value)) && shown.some((place) => each.rect[0] >= place[0] - 1 && each.rect[2] <= place[2] + 1 && each.rect[1] >= place[1] - 1 && each.rect[3] <= place[3] + 1));
    if (!word) return [];
    const [x0, y0, x1, y1] = word.rect;
    const inset = Math.min(2, (x1 - x0) / 4, (y1 - y0) / 4);
    const pointed = drag(words, statblock.page, [x0 + inset, y0 + inset, x1 - inset, y1 - inset], labels[key]);
    return pointed.words.length > 0 ? [{ key, words: pointed.words, parts: pointed.parts, value }] : [];
  });
}
