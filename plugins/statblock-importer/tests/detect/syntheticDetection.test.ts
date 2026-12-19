import { describe, expect, it } from 'vitest';
import { artBoxesOf, lineStream } from '../../src/detect/bookPages';
import { detectRecords } from '../../src/detect/detectRecords';
import type { BookPage } from '../../src/detect/detectTypes';
import { normKey, titleCase } from '../../src/detect/textNorm';
import { analysePage } from '../../src/pipeline/analysePage';
import { openSyntheticBook } from '../support/syntheticBook';

/** Detection on the synthetic PDF, read by MuPDF: boxed and unboxed creatures, records broken across columns and pages. */

describe('detection on the synthetic book', () => {
  it('finds every creature once, boxed or not, broken across columns or pages', async () => {
    const book = await openSyntheticBook();
    const pages: BookPage[] = Array.from({ length: book.expected.pageCount }, (_, page) => {
      const content = book.source.page(page);
      return { analysis: analysePage(content, book.context), art: artBoxesOf(content) };
    });
    const detection = detectRecords(lineStream(pages));
    const names = detection.records.map((record) => normKey(record.name));
    expect(names).toEqual(book.expected.statblocks.map((statblock) => normKey(statblock.name)));
    for (const record of detection.records) expect(record.name).toBe(titleCase(record.name));
    const eel = detection.records.find((record) => normKey(record.name) === 'lantern eel');
    expect(eel?.pages).toEqual([1]);
    const hare = detection.records.find((record) => normKey(record.name) === 'cinder hare');
    expect(hare?.pages).toEqual([2, 3]);
  });
});
