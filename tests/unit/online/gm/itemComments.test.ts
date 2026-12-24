import { describe, expect, it } from 'vitest';
import { bookItemOf } from '../../../../src/app/online/gm/book/bookItem.ts';
import { lootCardOf } from '../../../../src/app/online/gm/log/lootCard.ts';
import type { LootDraw } from '../../../../src/app/loot/lootRoller';

const draw: LootDraw = {
  id: 'd',
  notePath: 'Items/Bow.md',
  name: 'Sessile Oak Bow',
  source: [],
  description: 'Slams into targets. %%Only the GM knows it is cursed.%% On **Critical Damage** something is torn off.<!-- reroll if a player has one -->',
  properties: [{ id: 'details', label: 'Details', value: 'd8, _bulky_ %%see the curse%%' }],
};

describe("the GM's comments in an item", () => {
  it('never reach a book', () => {
    const item = bookItemOf(draw, '0123456789abcdef01234567', 1);
    expect(item?.description).toBe('Slams into targets.  On **Critical Damage** something is torn off.');
    expect(item?.properties).toEqual([{ label: 'Details', value: 'd8, _bulky_' }]);
  });

  it('never reach either in any other of its words, nor does what HTML hides', () => {
    const words = 'Fine %%SECRET%%<b hidden>SECRET</b>';
    const secret: LootDraw = { ...draw, name: words, type: words, rarity: words, price: words, description: words, properties: [{ id: 'p', label: words, value: words }] };
    const told = { name: 'Fine', type: 'Fine', rarity: 'Fine', price: 'Fine', description: 'Fine', properties: [{ label: 'Fine', value: 'Fine' }] };
    expect(bookItemOf(secret, '0123456789abcdef01234567', 1)).toMatchObject(told);
    expect(lootCardOf(secret)).toEqual(told);
    expect(JSON.stringify([bookItemOf(secret, '0123456789abcdef01234567', 1), lootCardOf(secret)])).not.toContain('SECRET');
  });

  it('leave the colour of its rarity as it is', () => {
    expect(bookItemOf({ ...draw, rarity: 'Rare %%SECRET%%' }, '0123456789abcdef01234567', 1)).toMatchObject({ rarity: 'Rare', tone: bookItemOf({ ...draw, rarity: 'Rare' }, '0123456789abcdef01234567', 1)?.tone });
    expect(bookItemOf({ ...draw, rarity: 'Rare' }, '0123456789abcdef01234567', 1)?.tone).not.toBeNull();
  });

  it('never reach the log', () => {
    const card = lootCardOf(draw);
    expect(JSON.stringify(card)).not.toMatch(/cursed|reroll|see the curse/);
    expect(card?.description).toContain('**Critical Damage**');
  });
});
