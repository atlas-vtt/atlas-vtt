import type { BookLine } from '../../src/detect/detectTypes';
import type { Rect } from '../../src/geometry/rect';
import type { DraggedWord } from '../../src/textReader/teach/fixes/fixTypes';
import { lineLetters as bookLetters, type Letter } from '../../src/textReader/teach/fixes/lineLetters';
import { pointedWords } from '../../src/ui/scan/book/pointWords';
import { inventedGlyphs } from './inventedGlyphs';

/**
 * Where the simulated users of the tests see a book line's letters and words. On a book made of invented lines each
 * letter of a span takes an equal share of its box (`inventedGlyphs`): those lines are the book's whole page, so that
 * is where its letters stand.
 */

export function lineLetters(line: BookLine): Letter[] {
  return bookLetters(line, inventedGlyphs([line])(line.page) ?? { page: line.page, spans: [] });
}

/** A line's words as a user sees them in `letters`: its runs of letters between spaces, each with the box of its letters. */
export function wordsOf(line: BookLine, letters: readonly Letter[]): DraggedWord[] {
  const words: DraggedWord[] = [];
  let text = '';
  let box: Rect | null = null;
  const end = (): void => {
    if (text !== '' && box) words.push({ text, page: line.page, line: line.index, rect: box });
    [text, box] = ['', null];
  };
  for (const letter of letters) {
    if (letter.box === null || letter.text.trim() === '') end();
    else {
      text += letter.text;
      box = box ? [Math.min(box[0], letter.box[0]), Math.min(box[1], letter.box[1]), Math.max(box[2], letter.box[2]), Math.max(box[3], letter.box[3])] : letter.box;
    }
  }
  end();
  return words;
}

export function lineWords(line: BookLine): DraggedWord[] {
  return wordsOf(line, lineLetters(line));
}

/** The words a drag over each of `rects` (one a line) takes on a page of the book's lines, as such a user sees them. */
export function draggedOver(lines: readonly BookLine[], page: number, rects: readonly Rect[]): DraggedWord[] {
  const words = lines.filter((line) => line.page === page).flatMap(lineWords);
  return rects.flatMap((rect) => pointedWords(words, page, rect).words);
}
