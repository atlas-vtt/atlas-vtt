import { describe, expect, it } from 'vitest';
import { anchorsOf, mayHoldStatblocks } from '../../src/scan/anchors';
import type { LayerLine } from '../../src/scan/scanTypes';

describe('signs of a statblock in a page’s text layer', () => {
  const line = (text: string): LayerLine => ({ text, x0: 60, y0: 150, x1: 160, y1: 160, words: [] });

  it('are its armour class and hit point lines, with or without the space before the number', () => {
    for (const text of ['AC 15', 'AC15', 'A C 15', '. HP 81 (9d10 + 32)', 'HP81']) {
      expect(mayHoldStatblocks([line(text)])).toBe(true);
      expect(anchorsOf([line(text)], 2)).toEqual([{ x: 120, y: 310 }]);
    }
  });

  it('are the ability table’s heading too, which marks the page and no place on it', () => {
    expect(mayHoldStatblocks([line('MOD SAVE MOD SAVE MOD SAVE')])).toBe(true);
    expect(anchorsOf([line('MOD SAVE MOD SAVE MOD SAVE')], 2)).toEqual([]);
  });

  it('are not in other text', () => {
    expect(mayHoldStatblocks([line('ACROSS the hills'), line('The HP of a dragon')])).toBe(false);
  });
});
