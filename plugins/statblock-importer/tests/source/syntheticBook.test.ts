import { afterAll, describe, expect, it } from 'vitest';
import { analysePage } from '../../src/pipeline/analysePage';
import { bookSuspects } from '../../src/pipeline/bookContext';
import { openSyntheticBook } from '../support/syntheticBook';
import { HYPHENS } from '../fixtures/pdf/bookContent';
import { PUA_CODEPOINTS, UNMAPPED_BASE } from '../fixtures/pdf/makeBook';

describe('the synthetic book through MuPDF and the pipeline', () => {
  afterAll(async () => (await openSyntheticBook()).source.close());

  it('reports the document', async () => {
    const { source, expected, bytes } = await openSyntheticBook();
    const info = source.info();
    expect(info.pageCount).toBe(expected.pageCount);
    expect(info.byteLength).toBe(bytes.byteLength);
    expect(info.encryption).toBeNull();
    expect(info.mayExtract).toBe(true);
    expect(info.textCoverage.kind).toBe('all');
    expect(info.pages.every((page) => page.width === 612 && page.height === 792)).toBe(true);
  });

  it('reads spans with fonts, sizes and quads', async () => {
    const { source } = await openSyntheticBook();
    const page = source.page(1);
    const name = page.spans.find((span) => span.text === 'MIRE LURKER');
    expect(name).toBeDefined();
    expect(page.fonts[name?.font ?? -1]?.family).toBe('Helvetica-Bold');
    expect(name?.size).toBeCloseTo(12, 1);
    expect(page.quads.length).toBe(page.spans.reduce((sum, span) => sum + span.text.length, 0) * 8);
  });

  it('finds images with their masks, and one object number for a repeated ornament', async () => {
    const { source, expected } = await openSyntheticBook();
    const background = source.page(expected.images.background[0] ?? 0).images;
    expect(background.some((image) => image.bbox[2] - image.bbox[0] >= 611 && image.bbox[3] - image.bbox[1] >= 791)).toBe(true);
    expect(source.page(expected.images.withAlpha).images.some((image) => image.hasMask && image.width === 96)).toBe(true);
    expect(source.page(expected.images.withoutAlpha).images.some((image) => !image.hasMask && image.width === 96)).toBe(true);
    expect(source.page(expected.images.tiledPage).images.filter((image) => image.width === 48)).toHaveLength(2);
    const ornaments = expected.images.ornamentPages.map((page) => source.page(page).images.find((image) => image.width === 16)?.xref);
    expect(new Set(ornaments).size).toBe(1);
    expect(ornaments[0]).toEqual(expect.any(Number));
  });

  it('flags pasteboard, invisible and repeating text as noise', async () => {
    const { source, expected, context } = await openSyntheticBook();
    // MuPDF leaves out text clipped by the CropBox; what is left of it is noise by `isOffPage`.
    const offPage = analysePage(source.page(expected.offPage.page), context);
    expect(offPage.spans.filter((span) => span.text.includes('PASTE')).every((span) => span.noise === 'off-page')).toBe(true);
    expect(offPage.lines.some((line) => line.text.includes('PASTE'))).toBe(false);
    const hidden = analysePage(source.page(expected.invisible.page), context);
    expect(hidden.spans.find((span) => span.text.includes(expected.invisible.text))?.noise).toBe('invisible');
    for (let page = 0; page < expected.pageCount; page++) {
      const analysis = analysePage(source.page(page), context);
      const footer = analysis.spans.filter((span) => span.text.startsWith('Invented Bestiary') || span.text.startsWith('Prepared for') || span.text.startsWith('Page '));
      expect(footer.length).toBeGreaterThanOrEqual(3);
      expect(footer.every((span) => span.noise === 'repeating')).toBe(true);
      expect(analysis.lines.some((line) => /^Armor \d/.test(line.text))).toBe(page > 0);
    }
  });

  it('keeps caption text out of the layout', async () => {
    const { source, context, expected } = await openSyntheticBook();
    expect(context.captionFonts).toEqual([expected.captionFont]);
    const page = analysePage(source.page(expected.images.withAlpha), context);
    const caption = page.spans.find((span) => span.family === expected.captionFont);
    expect(caption?.role).toBe('caption');
    expect(page.lines.some((line) => line.spans.includes(page.spans.indexOf(caption ?? page.spans[0]!)))).toBe(false);
  });

  it('reads every statblock name in a region of the right column, in reading order', async () => {
    const { source, context, expected } = await openSyntheticBook();
    for (const statblock of expected.statblocks) {
      const analysis = analysePage(source.page(statblock.page), context);
      const lineIndex = analysis.lines.findIndex((line) => line.text === statblock.name);
      expect(lineIndex, statblock.name).toBeGreaterThanOrEqual(0);
      const region = analysis.regions.find((candidate) => candidate.blocks.some((block) => analysis.blocks[block]?.lines.includes(lineIndex)));
      expect(region, statblock.name).toBeDefined();
      expect(region?.container !== null, statblock.name).toBe(statblock.boxed);
      if (statblock.column === 'full') expect((analysis.containers[region?.container ?? 0]?.[2] ?? 0) - (analysis.containers[region?.container ?? 0]?.[0] ?? 0)).toBeGreaterThan(400);
      else expect(region?.column, statblock.name).toBe(statblock.column);
    }
  });

  it('reads a statblock broken across columns as the left column first', async () => {
    const { source, context } = await openSyntheticBook();
    const analysis = analysePage(source.page(1), context);
    const texts = analysis.regions.flatMap((region) => region.blocks.flatMap((block) => analysis.blocks[block]?.lines.map((line) => analysis.lines[line]?.text ?? '') ?? []));
    expect(texts.indexOf('LANTERN EEL')).toBeLessThan(texts.indexOf('Lure. Its light draws the curious.'));
    expect(texts.indexOf('GLASS WYRMLING')).toBeLessThan(texts.indexOf('LANTERN EEL'));
    expect(texts.indexOf('Lure. Its light draws the curious.')).toBeLessThan(texts.indexOf('THORNBACK BOAR'));
  });

  it('decides line-end hyphens from the book’s own words', async () => {
    const { context, source } = await openSyntheticBook();
    for (const { left, right, decision } of HYPHENS) expect(context.hyphens[`${left}|${right}`]).toBe(decision);
    const page = analysePage(source.page(0), context);
    expect(page.lines.find((line) => line.text.endsWith('fire-'))?.endHyphen).toBe('keep');
  });

  it('collects private-use and unmapped glyphs per font and code', async () => {
    const { summaries } = await openSyntheticBook();
    const suspects = bookSuspects(summaries);
    const privateUse = suspects.filter((suspect) => suspect.kind === 'private-use').map((suspect) => suspect.code).sort();
    expect(privateUse).toEqual([PUA_CODEPOINTS['0'], PUA_CODEPOINTS['1'], PUA_CODEPOINTS['2'], PUA_CODEPOINTS['3'], PUA_CODEPOINTS['4']].sort());
    const unmapped = suspects.filter((suspect) => suspect.kind === 'unmapped');
    expect(unmapped.every((suspect) => suspect.space === 'gid')).toBe(true);
    expect(unmapped.map((suspect) => suspect.code - UNMAPPED_BASE).sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });
});
