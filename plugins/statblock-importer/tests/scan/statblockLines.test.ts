import { describe, expect, it } from 'vitest';
import { readStatblock } from '../../src/scan/fiveE/readStatblock';
import type { FiveEFields, ReadContext } from '../../src/scan/scanTypes';
import { PAGE, pick, read } from './houndReading';
import { abilityRow, columnOf, houndWith, INTELLECT_ROW, STRENGTH_ROW, TABLE_HEADING, type Cells, type HoundParts, type LineSpec } from './syntheticBox';

/**
 * The lines a statblock written by hand is read from: specks at their ends, divided words, signs
 * set apart, the layer beside them.
 */

describe('the lines a statblock is read from', () => {
  const desc = (reading: { fields: FiveEFields }): string | undefined => reading.fields.traits?.[0]?.desc;
  const entry = (...lines: LineSpec[]): Partial<HoundParts> => ({ body: [30, 'TRAITS', 15, ...lines] });

  it('leaves the specks at a line’s ends out', () => {
    expect(read(entry('| Keen Smell. The hound smells. ~')).fields.traits).toEqual([{ name: 'Keen Smell', desc: 'The hound smells.' }]);
  });

  it('keeps a plus sign at a line’s end after dice, where the sum goes on in the next line', () => {
    expect(desc(read(entry('Bite. It takes 10 (2d6 +', '3) Fire damage.')))).toBe('It takes 10 (2d6 + 3) Fire damage.');
  });

  it('makes a divided word whole and keeps a compound’s hyphen', () => {
    expect(desc(read(entry('Breath. The hound exhales fire in a 60-', 'foot Cone. Each crea-', 'ture in that area takes dam-', 'age.')))).toBe('The hound exhales fire in a 60-foot Cone. Each creature in that area takes damage.');
    expect(desc(read(entry('Blade. It wields a half-moon-', 'shaped blade.')))).toBe('It wields a half-moon-shaped blade.');
    // a compound of capitalised words keeps its hyphen: a divided word goes on in small letters
    expect(desc(read(entry('Form. If it can’t use Shape-', 'Shift, it is destroyed.')))).toBe('If it can’t use Shape-Shift, it is destroyed.');
  });

  it('pairs each line with the layer’s words at its height, where the layer lies a whole line too high or too low', () => {
    const base = houndWith({ armor: [{ text: 'AC I5 Initiative +2 (12)', layer: 'AC 15 Initiative +2 (12)' }] });
    const armor = base.ocr.findIndex((line) => line.text.startsWith('AC'));
    const twins = base.ocr.flatMap((line, at) => (at === armor ? [] : line.words.map(({ text, x0, y0, x1, y1 }) => ({ text, x0, y0, x1, y1 }))));
    const shifted = (dy: number): typeof base => ({ ...base, layer: [...base.layer, ...twins].map((word) => ({ ...word, y0: word.y0 + dy, y1: word.y1 + dy })) });
    for (const dy of [0, -50, 35]) expect(pick(readStatblock([shifted(dy)], PAGE), 'ac'), `${dy}`).toEqual({ fields: { ac: 15 }, flags: [] });
  });

  it('joins a sign to the number it stands apart from', () => {
    const at = (share: number): number => share;
    const row: Cells = [['STR', at(0.05)], ['8', at(0.125)], ['-', at(0.177)], ['1', at(0.193)], ['-', at(0.254)], ['1', at(0.27)], ...abilityRow(STRENGTH_ROW).slice(4)];
    const reading = read({ table: [TABLE_HEADING, row, abilityRow(INTELLECT_ROW)] });
    expect({ strength: reading.fields.stats?.[0], flags: reading.flags }).toEqual({ strength: 8, flags: [] });
  });

  it('takes the word a column’s next line begins with for a hyphen lost at the line’s end, and not the next column’s', () => {
    const known: ReadContext = { ...PAGE, bothReadings: { ours: new Map([['counterspell', 3], ['counter', 1], ['spell', 40]]), layer: new Map([['counterspell', 4]]) } };
    const first = houndWith(entry({ text: 'Lore. The warden casts Counter', layer: 'Lore. The warden casts Counter-' }));
    const sameColumn = houndWith(entry({ text: 'Lore. The warden casts Counter', layer: 'Lore. The warden casts Counter-' }, 'spell or Shield.'));
    expect(desc(readStatblock([sameColumn], known))).toBe('The warden casts Counterspell or Shield.');
    expect(desc(readStatblock([first, columnOf(['spell or Shield.'])], known))).toBe('The warden casts Counter spell or Shield.');
  });
});
