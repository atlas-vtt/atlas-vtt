import { SRD_KNOWN_NAMES } from './fiveE/knownNames';
import type { ReadContext, ScanBox, WordCounts } from './scanTypes';

/**
 * A statblock's name is printed in display capitals that read badly, while the text around it
 * spells the same words plainly. These are the counts a reader holds a name's words to, and the
 * words of running text that the word vote weighs.
 */

/** The words of each page's embedded text layer, by page index. */
export type PageVocabulary = ReadonlyMap<number, WordCounts>;

/** The key a word is counted by: its lower-case letters and digits. */
export function wordKey(word: string): string {
  return word.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function count(counts: Map<string, number>, word: string, shortest: number): void {
  const key = wordKey(word);
  if (key.length >= shortest) counts.set(key, (counts.get(key) ?? 0) + 1);
}

/** The words of recognised text, three letters or more, each with how often it stands there. */
export function wordCounts(texts: Iterable<string>): Map<string, number> {
  const counts = new Map<string, number>();
  for (const text of texts) {
    for (const word of text.toLowerCase().split(/[^a-z0-9'\u2019]+/)) count(counts, word, 3);
  }
  return counts;
}

/**
 * The words of a page's embedded layer, two letters or more. A hyphenated word counts whole and
 * by its parts, since a name may be printed either way.
 */
export function layerWordCounts(texts: Iterable<string>): Map<string, number> {
  const counts = new Map<string, number>();
  for (const text of texts) {
    for (const word of text.toLowerCase().split(/[^a-z0-9'\u2019-]+/)) {
      count(counts, word, 2);
      if (word.includes('-')) for (const part of word.split('-')) count(counts, part, 2);
    }
  }
  return counts;
}

/** The words on a page and the pages beside it: a statblock's name is most often spelled out there. */
export function nearbyWords(pages: PageVocabulary, page: number): Map<string, number> {
  const near = new Map<string, number>();
  for (const index of [page - 1, page, page + 1]) {
    for (const [word, times] of pages.get(index) ?? []) near.set(word, (near.get(word) ?? 0) + times);
  }
  return near;
}

/** The book's words as the recogniser has them in the body text of its statblocks. */
export function bookWordCounts(boxes: readonly ScanBox[]): Map<string, number> {
  return wordCounts(boxes.flatMap((box) => box.parts.flatMap((part) => part.ocr.map((line) => line.text))));
}

/**
 * Every word recognised in the book's statblocks, however short, by its key; a hyphenated word
 * counts whole and by its parts, as the layer's words do.
 */
export function everyWordCount(boxes: readonly ScanBox[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const box of boxes) {
    for (const part of box.parts) {
      for (const line of part.ocr) {
        for (const { text } of line.words) {
          count(counts, text, 1);
          if (text.includes('-')) for (const piece of text.split('-')) count(counts, piece, 1);
        }
      }
    }
  }
  return counts;
}

/** The pages' counts added up, kept for as long as no page joins them: a scan asks after every box. */
const totals = new WeakMap<PageVocabulary, { readonly pages: number; readonly counts: Map<string, number> }>();

/** The words of the embedded layer on all the pages known. */
export function layerTotals(pages: PageVocabulary): Map<string, number> {
  const known = totals.get(pages);
  if (known?.pages === pages.size) return known.counts;
  const counts = new Map<string, number>();
  for (const page of pages.values()) {
    for (const [word, times] of page) counts.set(word, (counts.get(word) ?? 0) + times);
  }
  totals.set(pages, { pages: pages.size, counts });
  return counts;
}

/**
 * What a reader of the whole book may know about the book around each of its boxes: the layer's
 * words on the pages around it, the words of the book's statblocks, and every word of both readings.
 */
export function bookContext(boxes: readonly ScanBox[], pages: PageVocabulary): (box: ScanBox) => ReadContext {
  const bookWords = bookWordCounts(boxes);
  const bothReadings = { ours: everyWordCount(boxes), layer: layerTotals(pages) };
  return (box) => ({ pageWords: nearbyWords(pages, box.page), bookWords, bothReadings, knownNames: SRD_KNOWN_NAMES });
}

/**
 * What a scan knows about the book around a box while it scans the box's page: the page's own
 * words and the known names. A reading asks about a place the more readily the less it knows, so
 * what a scan looks at covers what the reading of the whole book asks for.
 */
export function pageContext(pageWords: WordCounts): ReadContext {
  return { pageWords, knownNames: SRD_KNOWN_NAMES };
}
