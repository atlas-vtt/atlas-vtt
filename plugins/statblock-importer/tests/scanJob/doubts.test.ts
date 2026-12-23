import { describe, expect, it } from 'vitest';
import { draftOf, type BookDraft, type DraftStatblock } from '../../src/scanJob/book/bookDraft';
import { doubtMarks, flagsOn, shownDoubts, valueAt } from '../../src/scanJob/book/doubts';
import { draftFile, parseDraft } from '../../src/scanJob/book/draftParse';
import { draftReducer } from '../../src/scanJob/book/draftReducer';
import { sameValue } from '../../src/scanJob/book/fieldChanges';
import { nextStatblock } from '../../src/scanJob/book/nextStatblock';
import { plainDoubt } from '../../src/scanJob/doubtKind';
import type { StatblockFields } from '../../src/scanJob/scanJobTypes';
import { bookPdf, fiveE } from './scanFixtures';

const CHOICE = { templateId: 'builtin:5e-2024-monster', createMode: 'with', folder: 'Deep Dwellers' } as const;
const SHA = 'abc';
const ADDED_BY_HAND = plainDoubt('added-by-hand').flag;

function book(flags: readonly string[], extra: StatblockFields = {}): BookDraft {
  return draftOf(bookPdf(SHA, 'Deep Dwellers.pdf', 9), [fiveE(1, 'Aboleth', { saves: { strength: 5, dexterity: -1, constitution: 6, intelligence: 8, wisdom: 2, charisma: 4 }, ...extra }, flags)], CHOICE);
}

function only(draft: BookDraft): DraftStatblock {
  const [statblock] = draft.statblocks;
  if (!statblock) throw new Error('no statblock');
  return statblock;
}

/** The values as Atlas's sheet hands them back after an edit: every value, `change` over them. */
function edited(draft: BookDraft, change: StatblockFields): BookDraft {
  const statblock = only(draft);
  return draftReducer(draft, { type: 'setFields', id: statblock.id, values: { ...statblock.fields, ...change } });
}

const shown = (draft: BookDraft): string[] => shownDoubts(only(draft)).map((doubt) => doubt.flag);

describe('the doubts a statblock shows', () => {
  it('drop a doubt once the value it is about is changed, and show it again once the value is set back', () => {
    const draft = book(['ac-doubtful', 'initiative-unchecked']);
    expect(shown(draft)).toEqual(['ac-doubtful', 'initiative-unchecked']);
    const changed = edited(draft, { ac: 18 });
    expect(shown(changed)).toEqual(['initiative-unchecked']);
    expect(shown(edited(changed, { ac: 17 }))).toEqual(['ac-doubtful', 'initiative-unchecked']);
    expect(shown(draftReducer(changed, { type: 'resetFields', id: only(changed).id }))).toEqual(['ac-doubtful', 'initiative-unchecked']);
  });

  it('show a doubt again once its value is set back, though the reading wrote it as text and Atlas\'s sheet hands it back as a number', () => {
    // The cause: the reading writes the challenge rating as text ("10"), a rating typed in Atlas's sheet is stored as a number.
    const draft = book(['cr-xp-differ']);
    expect(only(draft).read.cr).toBe('10');
    const back = edited(edited(draft, { cr: 11 }), { cr: 10 });
    expect(sameValue(only(back).fields.cr, only(back).read.cr)).toBe(false);
    expect(shown(edited(draft, { cr: 11 }))).toEqual([]);
    expect(shown(back)).toEqual(['cr-xp-differ']);
  });

  it('keep a doubt about a whole record while it comes back with its keys in another order', () => {
    const draft = book(['table-rows:1']);
    const saves = only(draft).read.saves as Record<string, number>;
    const reordered = Object.fromEntries(Object.entries(saves).reverse());
    expect(shown(edited(draft, { saves: reordered }))).toEqual(['table-rows:1']);
    expect(shown(edited(draft, { saves: { ...reordered, wisdom: 4 } }))).toEqual([]);
  });

  it('drop a score\'s doubt when its own cell or its own save changes, never when another score does', () => {
    const draft = book(['CHA:doubtful', 'DEX:doubtful']);
    expect(shown(edited(draft, { stats: [21, 9, 15, 18, 15, 19] }))).toEqual(['DEX:doubtful']);
    expect(shown(edited(draft, { saves: { ...(only(draft).read.saves as Record<string, number>), dexterity: 3 } }))).toEqual(['CHA:doubtful']);
  });

  it('drop the doubt about the hit points when the hit dice are changed, a field of another key', () => {
    expect(shown(edited(book(['hp-unchecked']), { hit_dice: '20d10 + 60' }))).toEqual([]);
  });

  it('keep a doubt about no value until it is accepted, whatever changes', () => {
    const draft = edited(book([ADDED_BY_HAND]), { ac: 2, name: 'Kraken' });
    expect(shownDoubts(only(draft))).toEqual([plainDoubt('added-by-hand')]);
  });

  it('read a part of a value in every shape a note holds it', () => {
    const fields: StatblockFields = { stats: [10, 12], saves: [{ constitution: 6 }, { wisdom: 3 }], skillsaves: { stealth: 5 } };
    expect([valueAt(fields, 'stats.1'), valueAt(fields, 'saves.wisdom'), valueAt(fields, 'skillsaves.stealth'), valueAt(fields, 'saves.charisma'), valueAt(fields, 'gone.x')]).toEqual([12, 3, 5, undefined, undefined]);
  });

  it('leave no doubt shown on a statblock whose doubts are all taken care of', () => {
    const draft = book(['ac-doubtful']);
    const inDoubt = (statblock: DraftStatblock): boolean => shownDoubts(statblock).length > 0;
    expect(nextStatblock(draft, { page: 5, layout: 'spread', firstPagePaired: false, shown: null }, inDoubt)?.page).toBe(1);
    expect(nextStatblock(edited(draft, { ac: 18 }), { page: 5, layout: 'spread', firstPagePaired: false, shown: null }, inDoubt)).toBeNull();
  });
});

describe('accepting a doubt', () => {
  it('dismisses it for good, whatever its value does after, and no other', () => {
    const draft = book(['ac-doubtful', 'initiative-unchecked']);
    const accepted = draftReducer(draft, { type: 'acceptDoubts', id: only(draft).id, flags: ['ac-doubtful'] });
    expect(shown(accepted)).toEqual(['initiative-unchecked']);
    expect(shown(edited(edited(accepted, { ac: 18 }), { ac: 17 }))).toEqual(['initiative-unchecked']);
  });

  it('survives the draft being written and read back; a draft written before accepts nothing', () => {
    const draft = book(['ac-doubtful', 'CHA:doubtful']);
    const accepted = draftReducer(draft, { type: 'acceptDoubts', id: only(draft).id, flags: ['CHA:doubtful'] });
    const back = parseDraft(JSON.stringify(draftFile(accepted)), SHA);
    expect(back).toEqual(accepted);
    expect(back ? shown(back) : null).toEqual(['ac-doubtful']);
    const older = parseDraft(JSON.stringify(draftFile(draft)), SHA);
    expect(older ? only(older).accepted : null).toBeUndefined();
    expect(older ? shown(older) : null).toEqual(['ac-doubtful', 'CHA:doubtful']);
  });

  it('takes only flags the statblock has, and changes nothing once they are all accepted', () => {
    const draft = book(['ac-doubtful']);
    const once = draftReducer(draft, { type: 'acceptDoubts', id: only(draft).id, flags: ['ac-doubtful', 'no-hp'] });
    expect(only(once).accepted).toEqual(['ac-doubtful']);
    expect(draftReducer(once, { type: 'acceptDoubts', id: only(once).id, flags: ['ac-doubtful'] })).toBe(once);
  });
});

describe('the marks on Atlas\'s sheet', () => {
  it('put each doubt about a value on the first value it is about, the doubts on one value together', () => {
    const doubts = shownDoubts(only(book(['ac-doubtful', 'ac-differs:16', 'CHA:doubtful', ADDED_BY_HAND])));
    const marks = doubtMarks(doubts, ({ flag }) => `<${flag}>`);
    expect(marks).toEqual({ ac: { text: '<ac-doubtful> <ac-differs:16>' }, 'stats.5': { text: '<CHA:doubtful>' } });
    expect(flagsOn(doubts, 'ac')).toEqual(['ac-doubtful', 'ac-differs:16']);
  });
});
