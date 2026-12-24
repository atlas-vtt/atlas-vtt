import { describe, expect, it } from 'vitest';
import { coverageOf, looksLikePdf, outlineOf, samplePages } from '../../src/source/docInfo';

describe('document summary helpers', () => {
  it('samples pages evenly, first and last included', () => {
    expect(samplePages(5)).toEqual([0, 1, 2, 3, 4]);
    const pages = samplePages(415);
    expect(pages).toHaveLength(20);
    expect(pages[0]).toBe(0);
    expect(pages[19]).toBe(414);
  });

  it('tells a text layer on all, some or none of the sampled pages', () => {
    expect(coverageOf([0, 5], [120, 300]).kind).toBe('all');
    expect(coverageOf([0, 5], [3, 300])).toEqual({ sampled: [0, 5], withText: [5], kind: 'some' });
    expect(coverageOf([0, 5], [0, 19]).kind).toBe('none');
  });

  it('keeps the outline’s titles, pages and heights, dropping pages outside the book', () => {
    const outline = outlineOf([{ title: ' Adversaries ', page: 210, top: 72, down: [{ title: 'Tier 1', page: 211 }, { title: 'Broken', page: 999 }] }], 415);
    expect(outline).toEqual([{ title: 'Adversaries', page: 210, top: 72, children: [{ title: 'Tier 1', page: 211, top: null, children: [] }, { title: 'Broken', page: null, top: null, children: [] }] }]);
    expect(outlineOf(null, 10)).toEqual([]);
  });

  it('recognises a PDF header, also after junk', () => {
    expect(looksLikePdf(new TextEncoder().encode('%PDF-1.7\n'))).toBe(true);
    expect(looksLikePdf(new TextEncoder().encode('junk\n%PDF-1.4'))).toBe(true);
    expect(looksLikePdf(new TextEncoder().encode('PK\u0003\u0004'))).toBe(false);
  });
});
