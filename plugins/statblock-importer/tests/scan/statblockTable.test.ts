import { describe, expect, it } from 'vitest';
import { readStatblock } from '../../src/scan/fiveE/readStatblock';
import type { FiveEFields } from '../../src/scan/scanTypes';
import { looked, PAGE, read } from './houndReading';
import { abilityRow, houndWith, INTELLECT_ROW, STRENGTH_ROW, TABLE_HEADING, type AbilityCell, type HoundParts } from './syntheticBox';

/**
 * The ability table of a statblock written by hand, its cells settled by the recogniser, the layer
 * and second looks as the statblock reader settles them.
 */

describe('the ability table', () => {
  /** The table with Strength's cell as the recogniser read it, and the embedded layer's row where given. */
  const strength = (score: string, mod: string, save: string, layer?: readonly [string, string, string], labels?: readonly string[]): Partial<HoundParts> => {
    const row = abilityRow([['STR', score, mod, save], ...STRENGTH_ROW.slice(1)]);
    const layerRow = layer ? [['STR', ...layer] as const, ...STRENGTH_ROW.slice(1)].flat().join(' ') : undefined;
    return { table: [TABLE_HEADING, { text: row, ...(layerRow ? { layer: layerRow } : {}) }, abilityRow(INTELLECT_ROW)], ...(labels ? { labels } : {}) };
  };
  const scores = (reading: { fields: FiveEFields; flags: string[] }): { strength: number | null | undefined; saves: FiveEFields['saves']; flags: string[] } => ({ strength: reading.fields.stats?.[0], saves: reading.fields.saves, flags: reading.flags });

  it.each([
    ['score, modifier and save that agree', ['18', '+4', '+4'], undefined, 18, undefined, []],
    ['a minus', ['7', '−2', '−2'], undefined, 7, undefined, []],
    ['a save with the proficiency bonus', ['18', '+4', '+6'], undefined, 18, [{ strength: 6 }], []],
    ['a misread score from its modifier, in doubt', ['78', '+4', '+4'], undefined, 18, undefined, ['STR:doubtful']],
    ['a score with a digit read as its look-alike from its modifier, while the score as read fits nearly as well', ['13', '+4', '+4'], undefined, 18, undefined, ['STR:ambiguous']],
    ['a misread score from its modifier, sure where the layer reads its digits', ['78', '+4', '+4'], ['18', '+4', '+4'], 18, undefined, []],
    ['a save no reading has the digits of, in doubt', ['16', '+3', '+9'], undefined, 16, undefined, ['STR:doubtful']],
    ['a save read without its sign, signed as the arithmetic says', ['6', '−2', '2'], undefined, 6, undefined, []],
    ['letters for the digits they look like', ['l6', '+3', '+S'], undefined, 16, [{ strength: 5 }], []],
    ['two scores with one modifier, in doubt', ['16', '+3', '+3'], ['17', '+3', '+3'], 16, undefined, ['STR:doubtful']],
    ['a cell nothing fits, in doubt', ['99', '+77', '+55'], undefined, 20, undefined, ['STR:doubtful']],
  ] as const)('settles %s', (_case, [score, mod, save], layer, value, saves, flags) => {
    expect(scores(read(strength(score, mod, save, layer)))).toEqual({ strength: value, saves, flags });
  });

  it('tries every proficiency bonus while the challenge rating is unknown', () => {
    expect(scores(read(strength('20', '+5', '+11', undefined, ['Senses Passive Perception 12'])))).toEqual({ strength: 20, saves: [{ strength: 11 }], flags: ['no-cr'] });
  });

  it('flags a cell several scores fit as well', () => {
    const row = abilityRow([['STR', '1', '−5', ''], ...STRENGTH_ROW.slice(1)]).filter(([text]) => text !== '');
    expect(scores(read({ table: [TABLE_HEADING, row, abilityRow(INTELLECT_ROW)] }))).toEqual({ strength: 1, saves: undefined, flags: ['STR:ambiguous'] });
  });

  const wisdom = (score: string, mod: string, save: string, layer?: readonly AbilityCell[]): Partial<HoundParts> => {
    const row = abilityRow(INTELLECT_ROW.map((cell) => (cell[0] === 'WIS' ? ['WIS', score, mod, save] as const : cell)));
    return { table: [TABLE_HEADING, abilityRow(STRENGTH_ROW), { text: row, ...(layer ? { layer: layer.flat().join(' ') } : {}) }] };
  };

  it('asks about no cell a witness confirms', () => {
    expect(looked(wisdom('11', '+0', '+0'), {}).asked).toEqual([]);
    expect(looked(wisdom('T', '+0', '+0', INTELLECT_ROW), {}).asked).toEqual([]);
  });

  it('asks about score, modifier and save of a cell nothing confirms, each where it was read', () => {
    const reading = looked(wisdom('T', '+0', '+0'), {});
    expect(reading.flags).toEqual(['WIS:doubtful']);
    expect(reading.asked).toEqual(['T', '+0', '+0']);
  });

  it('asks about a number that was not read, at the place it should stand, clear of the words beside it', () => {
    const row = abilityRow(INTELLECT_ROW).filter((_, index) => index !== 7);
    const part = houndWith({ table: [TABLE_HEADING, abilityRow(STRENGTH_ROW), row] });
    const { flags, wanted } = readStatblock([part], PAGE);
    expect(flags).toEqual(['WIS:ambiguous']);
    expect(wanted).toHaveLength(3);
    const [, modifier, save] = wanted;
    const line = part.ocr.find((each) => each.text.startsWith('INT'));
    const tagAfter = line?.words.find((each) => each.text === 'CHA');
    expect([save?.y0, save?.y1]).toEqual([line?.y0, line?.y1]);
    expect(save?.x0).toBeGreaterThan(modifier?.x1 ?? Infinity);
    expect(save?.x1).toBeLessThan(tagAfter?.x0 ?? -Infinity);
    // around the place the heading's SAVE stands over
    const anchor = 100 + (0.262 + 0.335) * 900;
    expect(save?.x0).toBeLessThan(anchor);
    expect(save?.x1).toBeGreaterThan(anchor);
  });

  it('takes a look that reads all three numbers as settled for confirmation', () => {
    expect(scores(looked(wisdom('T', '+0', '+0'), { T: '11', '+0': '+0' }))).toEqual({ strength: 14, saves: undefined, flags: [] });
    expect(looked(wisdom('T', '+0', '+0'), { T: '11', '+0': '+0' }).fields.stats?.[4]).toBe(11);
    expect(looked(wisdom('T', '+0', '+0'), { T: '11', '+0': '+ 0' }).flags).toEqual([]);
  });

  it('takes a look that reads only the score for the score, where the row reads its modifier and save', () => {
    const reading = looked(wisdom('T', '+3', '+3'), { T: '17' });
    expect({ wisdom: reading.fields.stats?.[4], flags: reading.flags }).toEqual({ wisdom: 17, flags: [] });
  });

  it('settles a save over three readings', () => {
    const parts = wisdom('11', '+0', '42', INTELLECT_ROW.map((cell) => (cell[0] === 'WIS' ? ['WIS', '11', '+O', '+7'] as const : cell)));
    expect(read(parts).flags).toEqual(['WIS:doubtful']);
    const settled = looked(parts, { 11: '11', '+0': '+0', 42: '+2' });
    expect({ saves: settled.fields.saves, flags: settled.flags }).toEqual({ saves: [{ wisdom: 2 }], flags: [] });
  });

  it('keeps the doubt where the look reads a score neither witness read', () => {
    expect(looked(wisdom('T', '+0', '+0'), { T: '14', '+0': '+0' }).flags).toEqual(['WIS:doubtful']);
  });

  it('is left as it was by looks that read nothing, or nothing a table holds', () => {
    const alone = read(wisdom('T', '+0', '+0'));
    const { fields, flags } = looked(wisdom('T', '+0', '+0'), { T: '', '+0': '' });
    expect({ fields, flags }).toEqual(alone);
    const odd = looked(wisdom('T', '+0', '+0'), { T: '(1d8)', '+0': '110' });
    expect({ fields: odd.fields, flags: odd.flags }).toEqual(alone);
  });
});
