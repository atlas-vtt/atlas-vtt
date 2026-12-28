// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Graphics, Text, type Container } from 'pixi.js';
import { BarNumbers } from '../../../src/app/pixi/token-renderer/resources/BarNumbers';
import { carriesWhite, gaugeEndMark, gaugeTone } from '../../../src/app/pixi/token-renderer/resources/gaugeLook';
import { canvasBadgeColors, canvasThemeChanged } from '../../../src/app/pixi/utils/canvasBadgeColors';
import { RESOURCE_NUMBER_GAP } from '../../../src/app/pixi/ResourceBarLabel';
import { RESOURCE_COLORS } from '../../../src/app/resources/resourceColors';
import { contrastRatio } from '../../../src/app/styles/designTokens';
import { stubJsdomGraphics } from '../../mocks/jsdomGraphics';

const WELL = { x: -28, y: 0, width: 56, height: 10 };
const COLOURS = [...RESOURCE_COLORS.map(({ value }) => value), '#eab308', '#ef4444'].map((color) => Number.parseInt(color.slice(1), 16));

let restore: () => void;
beforeEach(() => { restore = stubJsdomGraphics(); });
afterEach(() => {
  restore();
  document.body.className = '';
  canvasThemeChanged();
});
function theme(name: 'dark' | 'light'): void {
  document.body.className = `theme-${name}`;
  canvasThemeChanged();
}

describe('the fill of a gauge', () => {
  it('stands out on a light theme without a mark, in every colour a resource may have, and its numbers read on it', () => {
    theme('light');
    const { stroke } = canvasBadgeColors();
    for (const color of COLOURS) {
      const tone = gaugeTone(color);
      const name = color.toString(16);
      expect(gaugeEndMark(tone), name).toBeNull();
      expect(contrastRatio(tone, carriesWhite(tone) ? 0xffffff : stroke), name).toBeGreaterThanOrEqual(3);
    }
  });

  it('keeps yellow bright, with dark numbers, and deepens green for white ones', () => {
    theme('light');
    expect(carriesWhite(gaugeTone(0xeab308))).toBe(false);
    expect(carriesWhite(gaugeTone(0x22c55e))).toBe(true);
  });

  it('keeps a colour that is deep already, and every colour on a dark theme', () => {
    theme('light');
    expect(gaugeTone(0xdc2626)).toBe(0xdc2626);
    theme('dark');
    for (const color of COLOURS) expect(gaugeTone(color)).toBe(color);
  });
});

describe('the numbers across a bar', () => {
  /** What is written, set by set, in the ink of each. */
  const sets = (numbers: BarNumbers): Array<{ text: string; ink: unknown }> => numbers.children
    .filter((child): child is Container => !(child instanceof Graphics) && child.visible)
    .map((label) => label.children.filter((part): part is Text => part instanceof Text))
    .map((texts) => ({ text: texts.map(({ text }) => text).join(''), ink: texts[0]!.style.fill }));
  /** Where the white set ends. */
  const GREEN = 0x16a34a;
  const edge = (numbers: BarNumbers): number => numbers.children.find((child): child is Graphics => child instanceof Graphics)!.getLocalBounds().maxX;

  it('are white on the fill and dark on the empty part of a light theme, parted where the fill ends', () => {
    theme('light');
    const numbers = new BarNumbers();
    numbers.setValue({ current: 3, max: 6 });
    numbers.place(WELL, 1, 1, 0.75, GREEN);
    const [dark, white] = sets(numbers);
    expect([dark!.text, white!.text]).toEqual(['3/6', '3/6']);
    expect(white!.ink).toBe(0xffffff);
    expect(dark!.ink).not.toBe(0xffffff);
    expect(edge(numbers)).toBeCloseTo(14);
    numbers.setValue({ current: 6, max: 6 });
    numbers.place(WELL, 1, 1, 1, GREEN);
    expect(sets(numbers).map(({ text }) => text)).toEqual(['6/6', '6/6']);
    expect(edge(numbers)).toBeCloseTo(28);
  });

  it('keep their slash whole where the fill ends in it, at half', () => {
    theme('light');
    const numbers = new BarNumbers();
    numbers.setValue({ current: 3, max: 6 });
    numbers.place(WELL, 1, 1, 0.5, GREEN);
    expect(edge(numbers)).toBeLessThan(-1);
    expect(edge(numbers)).toBeGreaterThan(-RESOURCE_NUMBER_GAP);
  });

  it('are one white set on a dark theme, also after the theme was a light one', () => {
    theme('light');
    const numbers = new BarNumbers();
    numbers.setValue({ current: 3, max: 6 });
    numbers.place(WELL, 1, 1, 0.5, GREEN);
    theme('dark');
    numbers.setValue({ current: 3, max: 6 });
    numbers.place(WELL, 1, 1, 0.5, GREEN);
    expect(sets(numbers)).toEqual([{ text: '3/6', ink: 0xffffff }]);
  });

  it('are in one ink across a bright fill', () => {
    theme('light');
    const numbers = new BarNumbers();
    numbers.setValue({ current: 20, max: 38 });
    numbers.place(WELL, 1, 1, 0.53, null);
    expect(sets(numbers)).toEqual([{ text: '20/38', ink: canvasBadgeColors().stroke }]);
  });

  it('are written once while the bar is at rest', () => {
    theme('light');
    const numbers = new BarNumbers();
    numbers.setValue({ current: 3, max: 6 });
    numbers.place(WELL, 1, 0, 0.5, GREEN);
    expect(numbers.children).toHaveLength(1);
  });
});
