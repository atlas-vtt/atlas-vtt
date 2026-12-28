import { describe, expect, it } from 'vitest';
import { editedPurse, MAX_PURSE_ROWS, parseAmount, parsePlayerMessage, type PurseRow } from '../../../../src/app/online/protocol/index.ts';
import { applyBookMessage, EMPTY_BOOK } from '../../../../src/app/online/gm/book/bookStore.ts';

const purse = (...rows: [name: string, amount: number][]): PurseRow[] => rows.map(([name, amount]) => ({ name, amount }));

describe('an edit of a purse', () => {
  it('says what its fields say while nobody else touched the purse, order and names included', () => {
    const shown = purse(['Gold', 37], ['Silver', 4]);
    for (const typed of [purse(['Silver', 4], ['gold', 40]), purse(['Crowns', 37], ['Silver', 4]), purse(['Gold', 0]), purse(['Gold', 1], ['Gold', 2]), []]) expect(editedPurse(shown, shown, typed)).toEqual(typed);
  });

  it('is a change against what the fields showed: coins that came or went meanwhile stay so', () => {
    const shown = purse(['Gold', 37]);
    expect(editedPurse(purse(['Gold', 57]), shown, purse(['Gold', 40]))).toEqual(purse(['Gold', 60]));
    expect(editedPurse(purse(['Gold', 57]), shown, purse(['Crowns', 37]))).toEqual(purse(['Crowns', 37], ['Gold', 20]));
    expect(editedPurse(purse(['Gold', 57]), shown, [])).toEqual(purse(['Gold', 20]));
    expect(editedPurse(purse(['Gold', 37], ['Pearls', 2]), shown, purse(['Gold', 30]))).toEqual(purse(['Gold', 30], ['Pearls', 2]));
  });

  it('takes no more than there is, and brings back no coin that went', () => {
    const shown = purse(['Gold', 37], ['Silver', 4]);
    expect(editedPurse(purse(['Gold', 5], ['Silver', 4]), shown, purse(['Gold', 10], ['Silver', 4]))).toEqual(purse(['Gold', 0], ['Silver', 4]));
    expect(editedPurse(purse(['Silver', 4]), shown, purse(['Gold', 37], ['Silver', 5]))).toEqual(purse(['Silver', 5]));
    expect(editedPurse(purse(['Silver', 4]), shown, purse(['Gold', 40], ['Silver', 4]))).toEqual(purse(['Gold', 3], ['Silver', 4]));
  });

  it('is refused where the purse holds no more kinds of coin', () => {
    const full = purse(...Array.from({ length: MAX_PURSE_ROWS }, (_, index): [string, number] => [`Coin ${index}`, 1]));
    expect(editedPurse(full, full.slice(1), [...full.slice(1), { name: 'Pearls', amount: 1 }])).toBeNull();
  });

  it('of a player\'s is read with what their page showed; an older page\'s takes the purse\'s place', () => {
    const message = parsePlayerMessage({ t: 'book-purse', purse: purse(['Gold', 40]), from: purse(['Gold', 37]) });
    const book = { ...EMPTY_BOOK, purse: purse(['Gold', 57]) };
    if (message?.t !== 'book-purse') throw new Error('not read');
    expect(applyBookMessage(book, message, 1, new Set())?.purse).toEqual(purse(['Gold', 60]));
    expect(applyBookMessage(book, { t: 'book-purse', purse: message.purse }, 1, new Set())?.purse).toEqual(purse(['Gold', 40]));
    expect(parsePlayerMessage({ t: 'book-purse', purse: [], from: [{ name: 'Gold', amount: -1 }] })).toBeNull();
  });
});

describe('an amount as typed', () => {
  it('is a whole number, its thousands set apart or not, and never another number than was typed', () => {
    for (const [text, amount] of [['', 0], [' 3 ', 3], ['1200', 1200], ['1,200', 1200], ['1.200', 1200], ['1 200 300', 1200300], ['1\u202f200', 1200]] as const) expect(parseAmount(text), text).toBe(amount);
    for (const text of ['1.5', '1,5', '1,20', '1.200,5', '1,200.300', '1234.567', '-2', '2e3', '.', '99999999999']) expect(parseAmount(text), text).toBeNull();
  });
});
