import { describe, expect, it } from 'vitest';
import { clampStripWidth, STRIP_WIDTH, STRIP_WIDTH_PROPERTY } from '../../src/ui/scan/book/stripWidth';
import { declarations } from '../support/stylesheet';

describe('the width of the strip', () => {
  it('keeps a width between the least and its share of a wide book view', () => {
    expect([clampStripWidth(500, 2000), clampStripWidth(100, 2000), clampStripWidth(1200, 2000), clampStripWidth(450.6, 2000)]).toEqual([500, STRIP_WIDTH.min, 800, 451]);
  });

  it('keeps its least width in a view too narrow for the share', () => {
    expect(clampStripWidth(500, 600)).toBe(STRIP_WIDTH.min);
  });

  it('starts at a default within its limits in a usual tab', () => {
    expect(clampStripWidth(STRIP_WIDTH.default, 1400)).toBe(STRIP_WIDTH.default);
  });

  it('is clamped by the stylesheet with the same limits as the tab is resized', () => {
    const columns = `grid-template-columns: minmax(0, 1fr) clamp(${STRIP_WIDTH.min}px, var(${STRIP_WIDTH_PROPERTY}, ${STRIP_WIDTH.default}px), ${STRIP_WIDTH.maxShare * 100}%)`;
    expect(declarations('.asi-importer .asi-book__main')).toContain(columns);
  });
});
