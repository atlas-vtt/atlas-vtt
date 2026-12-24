import { describe, expect, it } from 'vitest';
import type { Rect } from '../../src/geometry/rect';
import { applyPageTone } from '../../src/read/pageTone';

/**
 * The dark tone where a page's art is not one neat box: paper the art encloses goes dark with the page, and paintings
 * laid into the page's own background keep their colours, text beside them inverting as ever.
 */

type Colour = readonly [number, number, number];
const PAPER: Colour = [255, 255, 255];
const INK: Colour = [20, 20, 20];
const HIDE: Colour = [150, 110, 60];
const LEAF: Colour = [40, 110, 50];

class Sheet {
  readonly rgba: Uint8ClampedArray;

  constructor(readonly width: number, readonly height: number, paper: Colour = PAPER) {
    this.rgba = new Uint8ClampedArray(width * height * 4);
    this.paint([0, 0, width, height], () => paper);
  }

  paint([x0, y0, x1, y1]: Rect, colour: (x: number, y: number) => Colour): this {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) this.rgba.set([...colour(x, y), 255], (y * this.width + x) * 4);
    return this;
  }

  fill(rect: Rect, colour: Colour): this {
    return this.paint(rect, () => colour);
  }

  /** Lines of letters 6 px tall, in words. */
  text([x0, y0, x1, y1]: Rect): this {
    for (let y = y0; y < y1; y += 12) for (let x = x0; x < x1; x += 6) if (x % 42 !== 0) this.fill([x, y, x + 3, y + 6], INK);
    return this;
  }

  dark(pictures: readonly Rect[] = []): (x: number, y: number) => Colour {
    const out = applyPageTone(this.rgba, this.width, this.height, 'dark', this, pictures);
    return (x, y) => [out[(y * this.width + x) * 4]!, out[(y * this.width + x) * 4 + 1]!, out[(y * this.width + x) * 4 + 2]!];
  }
}

const isDark = ([r, g, b]: Colour): boolean => Math.max(r, g, b) < 60;
/** Whether `seen` is `printed`, a little dimmed. */
const isKept = (seen: Colour, printed: Colour): boolean => seen.every((value, at) => Math.abs(value - printed[at]! * 0.94) <= 3);

describe('paper that art encloses, in the dark tone', () => {
  it('goes dark between a creature\'s legs, and in the gaps a finger parts from it', () => {
    const sheet = new Sheet(400, 400).fill([100, 100, 300, 300], HIDE);
    // Between the legs, closed by the ground; beside it a slit between two fingers.
    sheet.fill([150, 180, 200, 260], PAPER).fill([203, 200, 208, 240], PAPER);
    const seen = sheet.dark([[90, 90, 310, 310]]);
    expect([isDark(seen(175, 220)), isDark(seen(205, 220)), isKept(seen(120, 120), HIDE)]).toEqual([true, true, true]);
  });

  it('stays bright where the painter left a glint, or a robe whose folds are nearly white', () => {
    const sheet = new Sheet(400, 400).fill([100, 100, 300, 300], HIDE).fill([130, 130, 138, 138], PAPER);
    sheet.paint([180, 150, 260, 280], (x) => (x % 10 < 5 ? [252, 252, 252] : [226, 228, 234]));
    const seen = sheet.dark([[90, 90, 310, 310]]);
    expect([seen(134, 134)[0] > 225, seen(182, 200)[0] > 225, seen(187, 200)[0] > 200]).toEqual([true, true, true]);
  });
});

describe('art in the page\'s own background, in the dark tone', () => {
  it('keeps its colours to its edge while the text beside it inverts', () => {
    const sheet = new Sheet(600, 800).fill([400, 0, 600, 800], LEAF).text([40, 40, 380, 700]);
    const seen = sheet.dark();
    expect([isKept(seen(500, 400), LEAF), isKept(seen(401, 400), LEAF), isDark(seen(396, 400)), seen(48, 42)[0] > 200]).toEqual([true, true, true, true]);
  });

  it('keeps the pale parts a painting surrounds: a ghost, a glow', () => {
    const sheet = new Sheet(600, 800).fill([100, 60, 500, 400], [60, 40, 110]).fill([260, 150, 340, 330], [214, 232, 246]).text([40, 440, 560, 760]);
    const seen = sheet.dark();
    expect([isKept(seen(300, 240), [214, 232, 246]), isKept(seen(262, 152), [214, 232, 246]), seen(47, 442)[0] > 200]).toEqual([true, true, true]);
  });

  it('leaves a black footer black, and inverts a title and a black drawing with the page', () => {
    const sheet = new Sheet(600, 800).fill([0, 760, 600, 800], INK);
    // A title's stroke, and a drawing in black ink with paper all through it.
    sheet.fill([60, 60, 72, 100], INK).paint([200, 200, 420, 420], (x, y) => ((x + y) % 40 < 26 && (x - 310) ** 2 + (y - 310) ** 2 < 11_000 ? INK : PAPER));
    const seen = sheet.dark();
    expect([isDark(seen(300, 780)), seen(65, 80)[0] > 200, seen(310, 300)[0] > 200 || seen(310, 310)[0] > 200]).toEqual([true, true, true]);
  });

  it('is told apart at the size of a thumbnail too', () => {
    const seen = new Sheet(120, 160).fill([80, 0, 120, 160], LEAF).dark();
    expect([isKept(seen(100, 80), LEAF), isDark(seen(40, 80))]).toEqual([true, true]);
  });

  it('is left alone inside a picture\'s box, whose own paper has gone dark', () => {
    const sheet = new Sheet(600, 800).fill([350, 100, 600, 700], LEAF).fill([200, 200, 360, 600], HIDE).fill([250, 300, 340, 480], PAPER);
    expect(isDark(sheet.dark([[180, 180, 360, 620]])(290, 390))).toBe(true);
  });
});
