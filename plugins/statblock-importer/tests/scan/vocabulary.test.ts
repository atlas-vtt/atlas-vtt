import { describe, expect, it } from 'vitest';
import { layerWordsIn, wordsOfRuns } from '../../src/scan/layerWords';
import type { OcrLine, ScanBox } from '../../src/scan/scanTypes';
import { everyWordCount, layerTotals, layerWordCounts, nearbyWords, wordCounts } from '../../src/scan/vocabulary';

describe('word counts', () => {
  it('counts recognised words of three letters and more by their letters and digits', () => {
    expect([...wordCounts(['The Dragon’s lair; the dragon', 'A 60-foot Cone of fire'])]).toEqual([['the', 2], ['dragons', 1], ['lair', 1], ['dragon', 1], ['foot', 1], ['cone', 1], ['fire', 1]]);
  });

  it('counts a hyphenated layer word whole and by its parts', () => {
    expect([...layerWordCounts(['Will-o’-Wisp of an owl'])]).toEqual([['willowisp', 1], ['will', 1], ['wisp', 1], ['of', 1], ['an', 1], ['owl', 1]]);
  });

  it('adds up a page and the pages beside it', () => {
    const pages = new Map([[3, new Map([['owlbear', 1]])], [4, new Map([['owlbear', 2], ['ogre', 1]])], [6, new Map([['ogre', 5]])]]);
    expect([...nearbyWords(pages, 4)]).toEqual([['owlbear', 3], ['ogre', 1]]);
    expect([...nearbyWords(pages, 5)]).toEqual([['owlbear', 2], ['ogre', 6]]);
    expect([...nearbyWords(pages, 0)]).toEqual([]);
  });
});

describe('every word of a book in both readings', () => {
  const line = (text: string): OcrLine => ({ text, x0: 0, y0: 0, x1: 10, y1: 10, baseline: 10, words: text.split(' ').map((word) => ({ text: word, confidence: 90, x0: 0, y0: 0, x1: 10, y1: 10 })) });
  const box = (...texts: string[]): ScanBox => ({ page: 0, rect: { x0: 0, y0: 0, x1: 10, y1: 10 }, scale: 1, parts: [{ role: 'column', rect: { x0: 0, y0: 0, x1: 10, y1: 10 }, layer: [], ocr: texts.map(line) }] });

  it('counts the recognised words of all statblocks, the shortest too, a hyphenated one whole and by its parts', () => {
    expect([...everyWordCount([box('It is on-its way'), box('to a 60-foot Cone;')])]).toEqual([['it', 1], ['is', 1], ['onits', 1], ['on', 1], ['its', 1], ['way', 1], ['to', 1], ['a', 1], ['60foot', 1], ['60', 1], ['foot', 1], ['cone', 1]]);
  });

  it('adds up the layer\u2019s words of all pages, and again once a page has joined them', () => {
    const pages = new Map([[3, new Map([['owlbear', 1]])], [4, new Map([['owlbear', 2], ['ogre', 1]])]]);
    const totals = layerTotals(pages);
    expect([...totals]).toEqual([['owlbear', 3], ['ogre', 1]]);
    expect(layerTotals(pages)).toBe(totals);
    pages.set(5, new Map([['ogre', 4]]));
    expect([...layerTotals(pages)]).toEqual([['owlbear', 3], ['ogre', 5]]);
  });
});

describe('words of the embedded layer', () => {
  const runs = [{ text: 'AC 1', xs: [10, 18, 26, 30], x1: 36 }, { text: '5 ', xs: [36, 42], x1: 46 }, { text: 'HP', xs: [46, 54], x1: 62 }];

  it('splits a line’s characters at white space, across runs, each word with the line\'s top and bottom and, where the runs give none of their own, the line\'s as its own', () => {
    expect(wordsOfRuns(runs, 100, 110)).toEqual([
      { text: 'AC', x0: 10, x1: 26, y0: 100, y1: 110, top: 100, bottom: 110 },
      { text: '15', x0: 30, x1: 42, y0: 100, y1: 110, top: 100, bottom: 110 },
      { text: 'HP', x0: 46, x1: 62, y0: 100, y1: 110, top: 100, bottom: 110 },
    ]);
  });

  it('gives a word its own glyphs\' top and bottom where the runs give them, beside the line\'s', () => {
    const tall = [{ text: '15 •', xs: [30, 36, 42, 46], x1: 70, heights: [[101, 109], [100, 110], [100, 110], [80, 115]] as const }];
    expect(wordsOfRuns(tall, 80, 115).map((word) => [word.text, word.y0, word.y1, word.top, word.bottom])).toEqual([['15', 80, 115, 100, 110], ['•', 80, 115, 80, 115]]);
  });

  it('hands out the words inside a region, in its raster’s pixels', () => {
    const line = { text: 'AC 15 HP', x0: 10, y0: 100, x1: 62, y1: 110, words: wordsOfRuns(runs, 100, 110) };
    const below = { ...line, y0: 300, y1: 310 };
    expect(layerWordsIn([line, below], { x0: 0, y0: 180, x1: 80, y1: 240 }, 2)).toEqual([
      { text: 'AC', x0: 20, x1: 52, y0: 200, y1: 220 },
      { text: '15', x0: 60, x1: 84, y0: 200, y1: 220 },
    ]);
  });
});
