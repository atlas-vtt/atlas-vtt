import { describe, expect, it } from 'vitest';
import { columnsOf } from '../../src/scan/pixels/columns';
import { crop } from '../../src/scan/pixels/crop';
import { downsample } from '../../src/scan/pixels/downsample';
import { edgeRuns, pageEdges, transpose } from '../../src/scan/pixels/edgeRuns';
import { enlarged } from '../../src/scan/pixels/enlarge';
import { levels } from '../../src/scan/pixels/levels';
import { aboveRule } from '../../src/scan/pixels/ruleBelow';
import type { GrayImage, Rect } from '../../src/scan/scanTypes';

function picture(width: number, height: number, fill: number): GrayImage {
  return { width, height, data: new Uint8Array(width * height).fill(fill) };
}

function paint(image: GrayImage, rect: Rect, value: number): void {
  for (let y = rect.y0; y < rect.y1; y++) image.data.fill(value, y * image.width + rect.x0, y * image.width + rect.x1);
}

describe('levels', () => {
  it('maps ink to black and the fill to white, and drops what lies between near the fill', () => {
    const image = picture(100, 100, 200);
    paint(image, { x0: 10, y0: 10, x1: 30, y1: 20 }, 30);
    paint(image, { x0: 40, y0: 40, x1: 60, y1: 60 }, 170);
    paint(image, { x0: 70, y0: 70, x1: 90, y1: 90 }, 110);
    const out = levels(image);
    const at = (x: number, y: number): number | undefined => out.data[y * 100 + x];
    expect(at(0, 0)).toBe(255);
    expect(at(15, 15)).toBe(0);
    expect(at(50, 50)).toBe(255);
    // black is 70 (ink + 40), white 155 (fill - 45): 110 lies between them
    expect(at(80, 80)).toBe(Math.round((110 - 70) * 255 / (155 - 70)));
  });

  it('leaves the picture it was given as it is', () => {
    const image = picture(30, 30, 180);
    paint(image, { x0: 5, y0: 5, x1: 25, y1: 8 }, 20);
    const before = [...image.data];
    levels(image);
    expect([...image.data]).toEqual(before);
  });
});

describe('crop', () => {
  it('cuts a rectangle out, row by row', () => {
    const image: GrayImage = { width: 4, height: 3, data: Uint8Array.from([0, 1, 2, 3, 10, 11, 12, 13, 20, 21, 22, 23]) };
    expect(crop(image, { x0: 1, y0: 1, x1: 3, y1: 3 })).toEqual({ width: 2, height: 2, data: Uint8Array.from([11, 12, 21, 22]) });
  });
});

describe('edge runs', () => {
  const image = picture(200, 300, 230);
  paint(image, { x0: 50, y0: 20, x1: 51, y1: 220 }, 40);
  paint(image, { x0: 120, y0: 0, x1: 200, y1: 280 }, 180);

  it('finds a thin dark line, with the steps into and out of it, and a step in luminance', () => {
    const runs = edgeRuns(image);
    expect(runs.filter((run) => run.kind === 'dip')).toEqual([{ x0: 50, x1: 50, y0: 20, y1: 219, kind: 'dip' }]);
    // the pixels three to either side are compared: a line also shows as a step three pixels before and after it, a step in six columns
    expect(runs.filter((run) => run.kind === 'up').map((run) => run.x0)).toEqual([53]);
    expect(runs.filter((run) => run.kind === 'down').map((run) => run.x0)).toEqual([47, 117, 118, 119, 120, 121, 122]);
    expect(runs.find((run) => run.x0 === 120)).toEqual({ x0: 120, x1: 120, y0: 0, y1: 279, kind: 'down' });
  });

  it('gives up a line shorter than asked for', () => {
    expect(edgeRuns(image, 250).filter((run) => run.kind === 'dip')).toEqual([]);
  });

  it('ends a run that reaches the bottom of the picture there', () => {
    const toBottom = picture(60, 200, 230);
    paint(toBottom, { x0: 30, y0: 50, x1: 31, y1: 200 }, 40);
    expect(edgeRuns(toBottom).filter((run) => run.kind === 'dip')).toEqual([{ x0: 30, x1: 30, y0: 50, y1: 199, kind: 'dip' }]);
    const nearBottom = picture(60, 200, 230);
    paint(nearBottom, { x0: 30, y0: 50, x1: 31, y1: 196 }, 40);
    expect(edgeRuns(nearBottom).filter((run) => run.kind === 'dip')).toEqual([{ x0: 30, x1: 30, y0: 50, y1: 195, kind: 'dip' }]);
  });

  it('turns a picture over its diagonal', () => {
    expect(transpose({ width: 3, height: 2, data: Uint8Array.from([1, 2, 3, 4, 5, 6]) })).toEqual({ width: 2, height: 3, data: Uint8Array.from([1, 4, 2, 5, 3, 6]) });
  });

  it('finds horizontal lines of at least 120 pixels', () => {
    const page = picture(300, 200, 230);
    paint(page, { x0: 20, y0: 100, x1: 280, y1: 101 }, 40);
    paint(page, { x0: 20, y0: 150, x1: 120, y1: 151 }, 40);
    const edges = pageEdges(page, 0.5);
    expect({ ...edges, horizontal: [] }).toEqual({ scale: 0.5, width: 300, height: 200, vertical: [], horizontal: [] });
    expect(edges.horizontal.filter((run) => run.kind === 'dip')).toEqual([{ x0: 20, x1: 279, y0: 100, y1: 100, kind: 'dip' }]);
    expect(new Set(edges.horizontal.map((run) => run.x1))).toEqual(new Set([279]));
  });
});

describe('columns of a box', () => {
  const pageWidth = 1000;

  function boxWithText(columns: readonly Rect[], header: Rect | null): GrayImage {
    const image = picture(pageWidth, 900, 215);
    for (const column of columns) {
      for (let y = column.y0 + 10; y < column.y1 - 10; y += 14) paint(image, { x0: column.x0 + 12, y0: y, x1: column.x1 - 12, y1: y + 6 }, 35);
    }
    if (header) paint(image, { x0: header.x0 + 12, y0: header.y0 + 12, x1: header.x1 - 12, y1: header.y1 - 12 }, 35);
    return image;
  }

  it('reads a narrow box as one column, without its border', () => {
    const box = { x0: 100, y0: 100, x1: 500, y1: 800 };
    expect(columnsOf(boxWithText([box], null), box, pageWidth)).toEqual({ header: null, columns: [{ x0: 103, y0: 103, x1: 497, y1: 797 }] });
  });

  it('splits a wide box at its gutter, below the band that spans it', () => {
    const box = { x0: 100, y0: 100, x1: 900, y1: 800 };
    const image = boxWithText([{ x0: 100, y0: 200, x1: 480, y1: 800 }, { x0: 520, y0: 200, x1: 900, y1: 800 }], { x0: 100, y0: 100, x1: 900, y1: 190 });
    const { header, columns } = columnsOf(image, box, pageWidth);
    expect(header).toEqual({ x0: 103, y0: 103, x1: 897, y1: 180 });
    // ink ends at 468 and begins again at 532: the columns part in the middle of what is free between
    expect(columns).toEqual([{ x0: 103, y0: 180, x1: 499, y1: 797 }, { x0: 499, y0: 180, x1: 897, y1: 797 }]);
  });

  it('reads a wide box without a gutter as one column', () => {
    const box = { x0: 100, y0: 100, x1: 900, y1: 800 };
    expect(columnsOf(boxWithText([box], null), box, pageWidth).columns).toEqual([{ x0: 103, y0: 103, x1: 897, y1: 797 }]);
  });

  it('finds the gutter of a box whose lower edge was found a few pixels down in dark art, and ends the columns where the fill ends', () => {
    const box = { x0: 100, y0: 100, x1: 900, y1: 800 };
    const image = boxWithText([{ x0: 100, y0: 200, x1: 480, y1: 790 }, { x0: 520, y0: 200, x1: 900, y1: 790 }], { x0: 100, y0: 100, x1: 900, y1: 190 });
    // the art under the box, one brighter row, and the box's own line above that
    paint(image, { x0: 0, y0: 793, x1: pageWidth, y1: 900 }, 20);
    paint(image, { x0: 0, y0: 792, x1: pageWidth, y1: 793 }, 200);
    paint(image, { x0: 100, y0: 789, x1: 900, y1: 792 }, 100);
    const { header, columns } = columnsOf(image, box, pageWidth);
    expect(header).toEqual({ x0: 103, y0: 103, x1: 897, y1: 180 });
    expect(columns).toEqual([{ x0: 103, y0: 180, x1: 499, y1: 789 }, { x0: 499, y0: 180, x1: 897, y1: 789 }]);
  });

  it('reads a box as one column still when dark art reaches far up into it', () => {
    const box = { x0: 100, y0: 100, x1: 900, y1: 800 };
    const image = boxWithText([{ x0: 100, y0: 200, x1: 480, y1: 700 }, { x0: 520, y0: 200, x1: 900, y1: 700 }], null);
    paint(image, { x0: 0, y0: 760, x1: pageWidth, y1: 900 }, 20);
    expect(columnsOf(image, box, pageWidth).columns).toHaveLength(1);
  });
});

describe('a heading above its rule', () => {
  /** A picture with a line of "text" at its top and a rule across it further down. */
  function headingPicture(ruleFrom: number, ruleTo: number, ruleAt = 40): GrayImage {
    const image = picture(300, 60, 255);
    paint(image, { x0: 10, y0: 12, x1: 110, y1: 32 }, 0);
    paint(image, { x0: ruleFrom, y0: ruleAt, x1: ruleTo, y1: ruleAt + 2 }, 0);
    return image;
  }

  it('is cut off two pixels above a long dark run across the picture', () => {
    const cut = aboveRule(headingPicture(0, 300));
    expect([cut.width, cut.height]).toEqual([300, 38]);
    expect(cut.data.some((value) => value === 0)).toBe(true);
    // a rule that crosses most of the picture, but not all of it, is one too
    expect(aboveRule(headingPicture(20, 200)).height).toBe(38);
  });

  it('is left as it is without a rule: a short stroke is none, nor is a dark run in the picture\u2019s upper part', () => {
    const short = headingPicture(10, 120);
    expect(aboveRule(short)).toBe(short);
    const above = headingPicture(0, 300, 6);
    expect(aboveRule(above)).toBe(above);
  });
});

describe('a smaller picture by averaging', () => {
  it('gives each pixel the mean of the area it covers', () => {
    const image: GrayImage = { width: 4, height: 4, data: Uint8Array.from([0, 100, 200, 200, 100, 200, 200, 200, 50, 50, 0, 40, 50, 50, 80, 120]) };
    expect(downsample(image, 2)).toEqual({ width: 2, height: 2, data: Uint8Array.from([100, 200, 50, 60]) });
  });

  it('counts a pixel on a border by the share inside it', () => {
    // three pixels into two: the middle one counts half for each
    const row: GrayImage = { width: 3, height: 1, data: Uint8Array.from([30, 90, 240]) };
    expect([...downsample(row, 2).data]).toEqual([50, 190]);
  });

  it('shrinks both ways alike and keeps a flat picture flat', () => {
    const page = picture(2500, 3182, 235);
    const small = downsample(page, 1100);
    expect([small.width, small.height]).toEqual([1100, 1401]);
    expect(new Set(small.data)).toEqual(new Set([235]));
  });

  it('keeps a thin dark line a dip between its sides, where the page had it', () => {
    const page = picture(2500, 1000, 235);
    paint(page, { x0: 1000, y0: 0, x1: 1004, y1: 900 }, 40);
    const small = downsample(page, 1100);
    // 1000 to 1004 of 2500 is 440 to 441.76 of 1100
    expect(edgeRuns(small).filter((run) => run.kind === 'dip')).toEqual([{ x0: 440, x1: 440, y0: 0, y1: 395, kind: 'dip' }, { x0: 441, x1: 441, y0: 0, y1: 395, kind: 'dip' }]);
  });

  it('returns a picture that is small enough as it is', () => {
    const image = picture(20, 10, 9);
    expect(downsample(image, 20)).toBe(image);
  });
});

describe('a larger picture', () => {
  it('is as many times as wide and as high, and keeps an even picture even', () => {
    const out = enlarged(picture(7, 5, 180), 2);
    expect([out.width, out.height]).toEqual([14, 10]);
    expect(new Set(out.data)).toEqual(new Set([180]));
  });

  it('keeps a stroke where it was, twice as thick, with its edges weighed from both sides', () => {
    const image = picture(6, 2, 255);
    paint(image, { x0: 2, y0: 0, x1: 4, y1: 2 }, 0);
    const out = enlarged(image, 2);
    // the stroke's two columns become four: three quarters dark at its edges, wholly dark between
    expect([...out.data.subarray(0, 12)]).toEqual([255, 255, 255, 191, 64, 0, 0, 64, 191, 255, 255, 255]);
    expect([...out.data.subarray(36, 48)]).toEqual([...out.data.subarray(0, 12)]);
  });
});
