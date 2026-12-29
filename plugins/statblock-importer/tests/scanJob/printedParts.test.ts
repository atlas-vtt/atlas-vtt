import { describe, expect, it } from 'vitest';
import { printedParts } from '../../src/scanJob/book/printedParts';

describe('the parts of a printed statblock its picture shows', () => {
  const statblock = {
    page: 4, rect: [60, 100, 200, 300] as const, furtherParts: [{ page: 5, rect: [60, 40, 200, 90] as const }],
    // A label the frame's left edge runs through, and words beside the frame that were read there by its other page.
    regions: { armour: [[52, 110, 120, 120]], speed: [[62, 130, 140, 140]] } as const,
    regionsBeyond: { 5: { bite: [[60, 50, 214, 60]], far: [[300, 50, 400, 60]] } as const },
  };

  it('hold every word read in them whole, on each page its own', () => {
    expect(printedParts(statblock)).toEqual([{ page: 4, rect: [52, 100, 200, 300] }, { page: 5, rect: [60, 40, 214, 90] }]);
  });

  it('are the frame as it was drawn where nothing is read yet', () => {
    expect(printedParts({ page: 4, rect: [60, 100, 200, 300] })).toEqual([{ page: 4, rect: [60, 100, 200, 300] }]);
  });
});
