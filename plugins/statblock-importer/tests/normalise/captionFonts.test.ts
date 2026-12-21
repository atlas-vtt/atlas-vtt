import { describe, expect, it } from 'vitest';
import { artBoxes, captionFonts, rectDistance } from '../../src/normalise/captionFonts';

describe('caption fonts', () => {
  it('counts only art: no backgrounds, no frames under text', () => {
    const background: [number, number, number, number] = [0, 0, 612, 792];
    const art: [number, number, number, number] = [300, 50, 560, 400];
    const frame: [number, number, number, number] = [50, 450, 290, 700];
    const lines = Array.from({ length: 20 }, (_, index): [number, number, number, number] => [55, 455 + index * 12, 285, 465 + index * 12]);
    lines.push([310, 380, 400, 390]);
    expect(artBoxes([background, art, frame], lines, 612, 792)).toEqual([art]);
  });

  it('measures distance between boxes', () => {
    expect(rectDistance([0, 0, 10, 10], [13, 14, 20, 20])).toBe(5);
    expect(rectDistance([0, 0, 10, 10], [5, 5, 20, 20])).toBe(0);
  });

  it('takes a family set almost only beside art, on several pages, that is not the body', () => {
    const usage = [
      { family: 'EllisHand', chars: 40, spans: 3, nearArt: 40, page: 3 },
      { family: 'EllisHand', chars: 30, spans: 2, nearArt: 29, page: 9 },
      { family: 'Eveleth', chars: 200, spans: 10, nearArt: 190, page: 3 },
      { family: 'Eveleth', chars: 400, spans: 20, nearArt: 10, page: 4 },
      { family: 'Questa', chars: 5000, spans: 100, nearArt: 5000, page: 3 },
      { family: 'OnePage', chars: 50, spans: 3, nearArt: 50, page: 2 },
      { family: 'Description', chars: 300, spans: 4, nearArt: 300, page: 2 },
      { family: 'Description', chars: 310, spans: 4, nearArt: 310, page: 5 },
    ];
    expect(captionFonts(usage)).toEqual(['EllisHand']);
  });
});
