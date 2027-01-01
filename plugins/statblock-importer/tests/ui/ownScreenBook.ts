import { draftOf } from '../../src/scanJob/book/bookDraft';
import { EMPTY_RECT, rectArea, unionAll, type Rect } from '../../src/geometry/rect';
import type { OwnReading } from '../../src/ownSchema/bookSchemaRecord';
import { readBySchema } from '../../src/ownSchema/readBySchema';
import type { LayerLine } from '../../src/scan/scanTypes';
import { statblockOverlap } from '../../src/textReader/teach/boxes/recordParts';
import { BEASTS, beastPage, noGlyphs, printed, type Beast } from '../bookSchema/printedPage';
import { bookPdf } from '../scanJob/scanFixtures';
import { SHA } from './taughtBook';
import type { ScreenBook } from './taughtScreen';

/** A page of invented beasts read by the real reading, each step of teaching through what was said of its words. */

const OWN: OwnReading = { name: 'Bestiary', schema: null, labels: { 'hit-points': 'Hit points', armour: 'Armor', initiative: 'Initiative' }, pictured: false };

/** `over`: the first frame holds that many of the beasts. */
export function beastBook(beasts: readonly Beast[] = BEASTS, over = 1): ScreenBook {
  const { lines: drawn, frames: each } = beastPage(beasts);
  const whole = unionAll(each.slice(0, over).flatMap(({ parts }) => parts.map(({ rect }) => rect)));
  const set = { lines: drawn, frames: [{ parts: [{ page: 0, rect: whole ?? EMPTY_RECT }] }, ...each.slice(over)] };
  const lines = printed(set.lines);
  const first = readBySchema(lines, set.frames, noGlyphs, OWN);
  const draft = draftOf(bookPdf(SHA, 'Bestiary.pdf', 1), first.statblocks, { templateId: null, createMode: 'with', folder: 'Bestiary' }, first.schema);
  return {
    // The user has drawn a box around each.
    draft: { ...draft, statblocks: draft.statblocks.map((statblock) => ({ ...statblock, boxed: true, included: true })) },
    lines: (page) => lines.filter((line) => line.page === page).map((line): LayerLine => {
      const [x0, y0, x1, y1] = line.bbox;
      const words = line.spans.flatMap((span) => [...span.text.matchAll(/\S+/g)].map((word) => {
        const left = span.bbox[0] + (word.index * span.size) / 2;
        return { text: word[0], x0: left, x1: left + (word[0].length * span.size) / 2, y0, y1, top: y0, bottom: y1 };
      }));
      return { x0, y0, x1, y1, text: line.text, words };
    }),
    teach: (_pages, teaching, _signal, _only, _ocr, own) => {
      const corrections = (teaching.corrections ?? []).map(({ statblock, correction }) => ({ frame: set.frames.findIndex((frame) => statblockOverlap(statblock, frame) > 0.5), correction }));
      const read = readBySchema(lines, set.frames, noGlyphs, own ?? OWN, corrections);
      return Promise.resolve({ learning: { candidates: set.frames.map((frame) => ({ ...frame, certainty: 1 })), next: null, settled: true }, fixes: [], values: { check: null, toCheck: 0, unsure: [] }, read: { template: null, statblocks: read.statblocks.map((statblock) => {
        const of = [...teaching.boxes, ...(teaching.held ?? [])].find((box) => statblockOverlap(box, { parts: [{ page: statblock.page, rect: statblock.rect }] }) > 0.5)?.id;
        return of === undefined ? statblock : { ...statblock, of };
      }), schema: read.schema }, skipped: [] });
    },
  };
}

/** Where `text` stands on the page, a hair inside its letters. */
export function wordsAt(book: ScreenBook, line: number, text: string): Rect {
  const own = book.lines?.(0)[line];
  const from = own?.text.indexOf(text) ?? -1;
  const taken: Rect[] = [];
  let at = 0;
  for (const word of own?.words ?? []) {
    const start = own?.text.indexOf(word.text, at) ?? 0;
    at = start + word.text.length;
    if (start >= from && at <= from + text.length) taken.push([word.x0, word.y0, word.x1, word.y1]);
  }
  const [first, last] = [taken[0], taken.at(-1)];
  if (from < 0 || !first || !last || rectArea(first) === 0) throw new Error(`"${text}" is not on line ${line}.`);
  return [first[0] + 1, first[1] + 2, last[2] - 1, last[3] - 2];
}
