import { describe, expect, it } from 'vitest';
import { withPairValue } from '../../../../src/app/statblocks/values/pairValues';

describe('one number of a pairs value written', () => {
  it('keeps the shape the note has: a record a record, a list a list', () => {
    expect(withPairValue({ dexterity: 3, wisdom: 1 }, 'dex', 'Dexterity', 5)).toEqual({ dexterity: 5, wisdom: 1 });
    expect(withPairValue([{ dexterity: 3 }, { wisdom: 1 }], 'dex', 'Dexterity', 5)).toEqual([{ dexterity: 5 }, { wisdom: 1 }]);
  });

  it('adds a number the value did not have, under the key of the score', () => {
    expect(withPairValue({ wisdom: 1 }, 'dex', 'Dexterity', 5)).toEqual({ wisdom: 1, dex: 5 });
    expect(withPairValue(undefined, 'dex', 'Dexterity', 5)).toEqual({ dex: 5 });
  });

  it('takes an emptied one out, and leaves nothing where it was the last', () => {
    expect(withPairValue({ dexterity: 3, wisdom: 1 }, 'dex', 'Dexterity', undefined)).toEqual({ wisdom: 1 });
    expect(withPairValue({ dexterity: 3 }, 'dex', 'Dexterity', undefined)).toBeUndefined();
  });
});
