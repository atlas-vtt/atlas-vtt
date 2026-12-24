import { describe, expect, it } from 'vitest';
import { parseTokenUI } from '../../../../src/app/online/protocol/tokenUI';
import { parseBookCharacter, parseBookResourceMessage } from '../../../../src/app/online/protocol/bookCharacter';

const bar = (direction: string, max: number): Record<string, unknown> => ({ colour: '#ffffff', direction, defeats: false, current: max, max });
const ui = (bars: unknown[]): unknown => ({ nameplate: false, downed: false, bars, conditions: [] });
const resource = (direction: string, max: number): Record<string, unknown> => ({ key: 'ac', name: 'AC', colour: '#ffffff', direction, current: max, max, editable: false });
const character = (resources: unknown[]): unknown => ({ name: 'Rat', art: null, ring: null, resources });

describe('static resource values sent to players', () => {
  it('reads a static bar of 0 and refuses a counting bar without a maximum', () => {
    expect(parseTokenUI(ui([bar('static', 0)]))?.bars).toEqual([bar('static', 0)]);
    expect(parseTokenUI(ui([bar('drains', 0)]))).toBeUndefined();
  });

  it('reads a sheet with a static value of 0 and refuses a counting one without a maximum', () => {
    expect(parseBookCharacter(character([resource('static', 0)]))?.resources).toHaveLength(1);
    expect(parseBookCharacter(character([resource('fills', 0)]))).toBeUndefined();
  });

  it('reads the socket a resource has on the token, and leaves out one that is none', () => {
    const slots = [4, undefined, 6, -1, 1.5, '1'].map((slot) => parseBookCharacter(character([{ ...resource('drains', 9), slot }]))?.resources[0]?.slot);
    expect(slots).toEqual([4, undefined, undefined, undefined, undefined, undefined]);
  });

  it('reads a step of a resource as a whole number to add, never beside a total', () => {
    const read = (fields: object): unknown => parseBookResourceMessage({ t: 'book-resource', key: 'hp', ...fields });
    expect(read({ add: -3 })).toEqual({ t: 'book-resource', key: 'hp', add: -3 });
    for (const fields of [{ add: 0 }, { add: 1.5 }, { add: '1' }, { add: 1e12 }, { add: 1, current: 4 }, { add: 1, max: 4 }]) expect(read(fields)).toBeNull();
  });
});
