import { describe, expect, it } from 'vitest';
import { sizePeaks } from '../../../src/textReader/ocr/ocrStyles';

describe('the sizes a recognised book is set in', () => {
  it('finds one size for each cluster of letter heights, however they scatter', () => {
    const peaks = sizePeaks([[9.7, 300], [10, 900], [10.3, 400], [13.8, 40], [14.1, 60], [14.3, 20]]);
    expect(peaks).toHaveLength(2);
    expect(peaks[0]).toBeCloseTo(10, 0);
    expect(peaks[1]).toBeCloseTo(14, 0);
  });
});
