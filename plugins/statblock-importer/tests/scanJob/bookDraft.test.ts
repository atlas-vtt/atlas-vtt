import { describe, expect, it } from 'vitest';
import { parseDoubt, plainDoubt } from '../../src/scanJob/doubtKind';
import { draftOf, readStatblocks, type BookDraft } from '../../src/scanJob/book/bookDraft';
import { boxStatblock, draftReducer, type DraftAction } from '../../src/scanJob/book/draftReducer';
import { changedKeys, fieldsOf } from '../../src/scanJob/book/fieldChanges';
import { rectFrom, squareFrom, viewCount, viewOf, viewPages, viewSlots, type Paging } from '../../src/read/spreads';
import { shownDoubts } from '../../src/scanJob/book/doubts';
import { nextStatblock, type ReadingPlace, type StatblockPlace } from '../../src/scanJob/book/nextStatblock';
import { newId } from '../../src/scanJob/book/ownWork';
import type { BoxReading } from '../../src/scanJob/reading/statblockReader';
import type { Rect } from '../../src/geometry/rect';
import { bookPdf, fiveE, tickedDraftOf } from './scanFixtures';
import { PAIRED, SINGLE, SPREAD } from '../support/paging';

const PDF = bookPdf('abc', 'Deep Dwellers.pdf', 9);
const CHOICE = { templateId: 'builtin:5e-2024-monster', createMode: 'with', folder: 'Deep Dwellers' } as const;

/** The next ticked statblock with a doubt shown, as the screen turns to it. */
const nextDoubt = (draft: BookDraft, at: ReadingPlace): StatblockPlace | null => nextStatblock(draft, at, (statblock) => statblock.included && shownDoubts(statblock).length > 0);

const FOUND = [fiveE(1, 'Aboleth', {}, ['CHA:doubtful']), fiveE(4, 'Goblin'), fiveE(7, 'Ogre', {}, ['hp-unchecked'])];

function book(ticked = true): BookDraft {
  return (ticked ? tickedDraftOf : draftOf)(PDF, FOUND, CHOICE);
}

function apply(draft: BookDraft, ...actions: DraftAction[]): BookDraft {
  return actions.reduce(draftReducer, draft);
}

/** A box drawn at `rect` around a statblock of its own, `id`, and read by itself. */
function drawn(page: number, rect: Rect, id: string, reading: BoxReading = { fields: {}, doubts: [] }): DraftAction[] {
  return [{ type: 'box', id, frame: { parts: [{ page, rect }] } }, { type: 'teach', statblocks: [...FOUND, boxStatblock(id, { page, rect }, reading)], template: null }];
}

describe('the spreads of a book', () => {
  const views = (pageCount: number, paging: Paging): readonly (readonly number[])[] => Array.from({ length: viewCount(pageCount, paging) }, (_, view) => viewPages(view, pageCount, paging));

  it('show the first page alone, then two pages side by side, and a last odd page alone', () => {
    expect(views(6, SPREAD)).toEqual([[0], [1, 2], [3, 4], [5]]);
    expect(views(5, SPREAD)).toEqual([[0], [1, 2], [3, 4]]);
    expect(views(1, SPREAD)).toEqual([[0]]);
    expect(views(0, SPREAD)).toEqual([]);
    expect(viewPages(9, 3, SPREAD)).toEqual([]);
  });

  it('show the first page beside the second where the book asks, then two by two, and a last odd page alone', () => {
    expect(views(6, PAIRED)).toEqual([[0, 1], [2, 3], [4, 5]]);
    expect(views(5, PAIRED)).toEqual([[0, 1], [2, 3], [4]]);
    expect(views(1, PAIRED)).toEqual([[0]]);
    expect(views(0, PAIRED)).toEqual([]);
    expect(viewPages(9, 3, PAIRED)).toEqual([]);
  });

  it('stand a first page alone on the right and a last page left over on the left', () => {
    expect([viewSlots(0, 5, SPREAD), viewSlots(3, 6, SPREAD), viewSlots(0, 1, SPREAD)]).toEqual([[null, 0], [5, null], [null, 0]]);
    expect([viewSlots(0, 5, PAIRED), viewSlots(2, 5, PAIRED), viewSlots(0, 1, PAIRED)]).toEqual([[0, 1], [4, null], [0, null]]);
    expect(viewSlots(2, 5, SINGLE)).toEqual([2]);
  });

  it('find the view of every page', () => {
    for (const paging of [SPREAD, PAIRED, SINGLE]) {
      for (const pageCount of [1, 2, 7, 8]) {
        expect(views(pageCount, paging).flat()).toEqual(Array.from({ length: pageCount }, (_, page) => page));
        for (let page = 0; page < pageCount; page++) expect(viewPages(viewOf(page, paging), pageCount, paging)).toContain(page);
      }
    }
  });

  it('go to the page of the next ticked statblock in doubt, in a later spread or page, round to the start', () => {
    const draft = book();
    const pageOf = (from: BookDraft, page: number, paging: Paging): number | undefined => nextDoubt(from, { page, ...paging, shown: null })?.page;
    expect(pageOf(draft, 0, SPREAD)).toBe(1);
    expect(pageOf(draft, 2, SPREAD)).toBe(7);
    expect(pageOf(draft, 7, SPREAD)).toBe(1);
    expect(pageOf(draft, 1, SINGLE)).toBe(7);
    // The second page stands beside the first: its statblock is in view, and the next in doubt is the one after it.
    expect(pageOf(draft, 0, PAIRED)).toBe(7);
    expect(pageOf(apply(draft, ...drawn(2, [300, 60, 560, 500], 'added-1')), 1, SINGLE)).toBe(2);
    const unticked = apply(draft, { type: 'toggle', id: 'statblock-7' }, { type: 'toggle', id: 'statblock-1' });
    expect(nextDoubt(unticked, { page: 0, ...SPREAD, shown: null })).toBeNull();
  });

  it('goes from the statblock shown to the next in doubt on its own page, whether or not the shown one is in doubt', () => {
    // several statblocks on one page, the one shown without a doubt and before one with a doubt
    const onePage = [fiveE(1, 'Mage', {}, ['hp-unchecked']), fiveE(2, 'Knight'), fiveE(3, 'Archmage', {}, ['hp-unchecked']), fiveE(4, 'Assassin', {}, ['hp-unchecked'])];
    const draft = tickedDraftOf(PDF, onePage.map((statblock, index) => ({ ...statblock, page: index === 3 ? 5 : 3 })), CHOICE);
    expect(nextDoubt(draft, { page: 3, ...SPREAD, shown: 'statblock-2' })?.statblockId).toBe('statblock-3');
    expect(nextDoubt(draft, { page: 3, ...SPREAD, shown: 'statblock-1' })?.statblockId).toBe('statblock-3');
    expect(nextDoubt(draft, { page: 3, ...SPREAD, shown: 'statblock-3' })?.statblockId).toBe('statblock-4');
  });
});

describe('a square drawn on a page', () => {
  const page = { width: 600, height: 800 };

  it('is as large as the longer side of the drag, towards where the pointer went', () => {
    expect(squareFrom({ x: 100, y: 100 }, { x: 160, y: 120 }, page)).toEqual([100, 100, 160, 160]);
    expect(squareFrom({ x: 300, y: 300 }, { x: 280, y: 200 }, page)).toEqual([200, 200, 300, 300]);
  });

  it('stays on the page', () => {
    expect(squareFrom({ x: 550, y: 100 }, { x: 900, y: 300 }, page)).toEqual([550, 100, 600, 150]);
    expect(squareFrom({ x: 40, y: 30 }, { x: -100, y: -100 }, page)).toEqual([10, 0, 40, 30]);
    expect(squareFrom({ x: -20, y: 900 }, { x: 50, y: 700 }, page)).toEqual([0, 700, 100, 800]);
  });
});

describe('a box drawn around a statblock', () => {
  it('reaches from where the drag began to where it ended, on the page', () => {
    const page = { width: 600, height: 800 };
    expect(rectFrom({ x: 100, y: 100 }, { x: 160, y: 400 }, page)).toEqual([100, 100, 160, 400]);
    expect(rectFrom({ x: 300, y: 300 }, { x: 280, y: 200 }, page)).toEqual([280, 200, 300, 300]);
    expect(rectFrom({ x: 550, y: -10 }, { x: 900, y: 300 }, page)).toEqual([550, 0, 600, 300]);
  });
});

describe('a draft of a book', () => {
  it('starts with no statblock ticked, its values as read, and nothing saved', () => {
    const draft = book(false);
    expect(draft.statblocks.map((statblock) => [statblock.included, statblock.art, statblock.fields === statblock.read])).toEqual([[false, null, true], [false, null, true], [false, null, true]]);
    expect([draft.tokens, draft.saved]).toEqual([[], []]);
    expect(readStatblocks(draft).map((statblock) => statblock.fields.name)).toEqual(['Aboleth', 'Goblin', 'Ogre']);
  });

  it('ticks and unticks a statblock', () => {
    const draft = apply(book(), { type: 'toggle', id: 'statblock-4' });
    const ticked = (of: BookDraft): boolean[] => of.statblocks.map(({ included }) => included);
    expect([ticked(draft), ticked(apply(draft, { type: 'toggle', id: 'statblock-4' }))]).toEqual([[true, false, true], [true, true, true]]);
  });

  it('changes a value, keeps the value as read, and resets it', () => {
    const draft = apply(book(), { type: 'setField', id: 'statblock-1', key: 'ac', value: 18 }, { type: 'setField', id: 'statblock-1', key: 'lair', value: 'A grotto' });
    const aboleth = draft.statblocks[0];
    expect([aboleth?.fields.ac, aboleth?.read.ac, aboleth?.fields.lair]).toEqual([18, 17, 'A grotto']);
    const reset = apply(draft, { type: 'resetField', id: 'statblock-1', key: 'ac' }, { type: 'resetField', id: 'statblock-1', key: 'lair' });
    expect(reset.statblocks[0]?.fields).toEqual(reset.statblocks[0]?.read);
  });

  it('takes the values a sheet hands back as one change, and sets every value back to what was read', () => {
    const before = book().statblocks[0]?.fields ?? {};
    const draft = apply(book(), { type: 'setFields', id: 'statblock-1', values: { ...before, ac: 18, lair: 'A grotto' } });
    const aboleth = draft.statblocks[0];
    expect([aboleth?.fields.ac, aboleth?.fields.lair, aboleth?.fields.hp, aboleth?.read.ac]).toEqual([18, 'A grotto', 150, 17]);
    expect(aboleth && changedKeys(aboleth)).toEqual(['ac', 'lair']);
    expect(apply(draft, { type: 'setFields', id: 'statblock-1', values: { ...aboleth?.fields } })).toBe(draft);
    // A value cleared in the sheet is missing from what it hands back, and goes.
    const { hp: _cleared, ...withoutHp } = aboleth?.fields ?? {};
    expect(apply(draft, { type: 'setFields', id: 'statblock-1', values: withoutHp }).statblocks[0]?.fields.hp).toBeUndefined();
    const reset = apply(draft, { type: 'resetFields', id: 'statblock-1' });
    expect(reset.statblocks[0]?.fields).toEqual(reset.statblocks[0]?.read);
    expect(reset.statblocks[0] && changedKeys(reset.statblocks[0])).toEqual([]);
    expect(apply(reset, { type: 'resetFields', id: 'statblock-1' })).toBe(reset);
  });

  it('holds a sheet\'s values as field values, leaving out what no field can hold', () => {
    expect(fieldsOf({ ac: 18, gear: ['rope', undefined], when: () => 1, cleared: null })).toEqual({ ac: 18, gear: ['rope', null], cleared: null });
  });

  it('keeps the same draft for an action that changes nothing', () => {
    const draft = book();
    expect(apply(draft, { type: 'setField', id: 'statblock-1', key: 'ac', value: 17 })).toBe(draft);
    expect(apply(draft, { type: 'toggle', id: 'nobody' })).toBe(draft);
  });

  it('names the book\'s template for every statblock until one is given a template of its own', () => {
    const draft = book();
    expect(draft.statblocks.map((statblock) => statblock.templateId)).toEqual([null, null, null]);
    const ships = apply(draft, { type: 'chooseTemplate', id: 'statblock-4', templateId: 'ships' });
    expect(ships.statblocks.map((statblock) => statblock.templateId)).toEqual([null, 'ships', null]);
    expect(apply(ships, { type: 'chooseTemplate', id: 'statblock-4', templateId: 'ships' })).toBe(ships);
    expect(apply(ships, { type: 'chooseTemplate', id: 'statblock-4', templateId: null }).statblocks[1]?.templateId).toBeNull();
  });

  it('takes another game system for every statblock, a template one of them had of its own too, and keeps the user\'s values', () => {
    const edited = apply(book(), { type: 'chooseTemplate', id: 'statblock-4', templateId: 'ships' }, { type: 'setField', id: 'statblock-1', key: 'ac', value: 18 });
    const cairn = apply(edited, { type: 'chooseSystem', templateId: 'builtin:cairn-creature', createMode: 'extended' });
    expect([cairn.templateId, cairn.createMode, cairn.statblocks.map((statblock) => statblock.templateId)]).toEqual(['builtin:cairn-creature', 'extended', [null, null, null]]);
    expect(cairn.statblocks[0]?.fields.ac).toBe(18);
    expect(apply(cairn, { type: 'chooseSystem', templateId: 'builtin:cairn-creature', createMode: 'extended' })).toBe(cairn);
    expect(apply(cairn, { type: 'chooseSystem', templateId: null, createMode: 'new' })).toMatchObject({ templateId: null, createMode: 'new' });
  });

  it('adds the fields a chosen template lacks or leaves them out, and makes a template from the book either way for another system', () => {
    const chosen = book();
    expect(apply(chosen, { type: 'chooseMode', createMode: 'extended' }).createMode).toBe('extended');
    expect(apply(chosen, { type: 'chooseMode', createMode: 'with' })).toBe(chosen);
    const another = apply(chosen, { type: 'chooseSystem', templateId: null, createMode: 'new' });
    expect(apply(another, { type: 'chooseMode', createMode: 'with' })).toBe(another);
  });

  it('adds a statblock read from a box drawn by hand, ticked, in the book\'s order, with a doubt that says so', () => {
    const reading = { fields: { name: 'Gnoll', ac: 15 }, doubts: [parseDoubt('hp-unchecked')] };
    const draft = apply(book(), ...drawn(4, [320, 60, 560, 400], 'added-1', reading));
    expect(draft.statblocks.map((statblock) => statblock.id)).toEqual(['statblock-1', 'statblock-4', 'added-1', 'statblock-7']);
    expect(draft.statblocks[2]).toEqual({ id: 'added-1', page: 4, rect: [320, 60, 560, 400], read: reading.fields, fields: reading.fields, doubts: [plainDoubt('added-by-hand'), parseDoubt('hp-unchecked')], included: true, boxed: true, art: null, templateId: null });
    // Left of the column the page's statblock stands in, or above it there: before it.
    const left = apply(draft, ...drawn(4, [10, 500, 30, 700], 'added-2'));
    const above = apply(left, ...drawn(7, [40, 10, 300, 60], 'added-3'));
    expect(above.statblocks.map((statblock) => statblock.id)).toEqual(['statblock-1', 'added-2', 'statblock-4', 'added-1', 'added-3', 'statblock-7']);
  });

  it('gives a new statblock an id by where it starts, which no other and no record of an import has', () => {
    const at = { parts: [{ page: 7, rect: [40.4, 10, 300, 60] }] } as const;
    const once = apply(book(), { type: 'box', id: newId(book(), at), frame: at });
    expect(once.statblocks.map((statblock) => statblock.id)).toContain('at-8-40-10');
    expect(newId(once, at)).toBe('at-8-40-10-2');
    const recorded: BookDraft = { ...book(), saved: [{ of: { kind: 'note', id: 'at-8-40-10' }, path: 'Deep Dwellers/Gnoll.md', written: 'w', made: 'm' }] };
    expect(newId(recorded, at)).toBe('at-8-40-10-2');
  });

  it('sets a statblock\'s art from a page or from the vault, and removes it', () => {
    const cropped = apply(book(), { type: 'setArt', id: 'statblock-7', art: { kind: 'crop', crop: { page: 7, rect: [10, 10, 110, 110] } } });
    expect(cropped.statblocks[2]?.art).toEqual({ kind: 'crop', crop: { page: 7, rect: [10, 10, 110, 110] } });
    const chosen = apply(cropped, { type: 'setArt', id: 'statblock-7', art: { kind: 'vault', path: 'Art/Ogre.webp' } });
    expect(chosen.statblocks[2]?.art).toEqual({ kind: 'vault', path: 'Art/Ogre.webp' });
    expect(apply(chosen, { type: 'setArt', id: 'statblock-7', art: null }).statblocks[2]?.art).toBeNull();
  });

  it('adds, renames and removes tokens, each with an id of its own', () => {
    const crop = { page: 2, rect: [0, 0, 50, 50] } as const;
    const two = apply(book(), { type: 'addToken', name: 'Token 1', crop }, { type: 'addToken', name: 'Goblin', crop });
    expect(two.tokens.map((token) => [token.id, token.name])).toEqual([['t1', 'Token 1'], ['t2', 'Goblin']]);
    const renamed = apply(two, { type: 'renameToken', id: 't1', name: 'Wolf' }, { type: 'removeToken', id: 't2' });
    expect(renamed.tokens.map((token) => [token.id, token.name])).toEqual([['t1', 'Wolf']]);
    const third = apply(renamed, { type: 'addToken', name: 'Bat', crop });
    // No id is given twice: going back a step may bring the removed token back.
    expect(third.tokens.map((token) => token.id)).toEqual(['t1', 't3']);
    expect(apply(apply(two, { type: 'removeToken', id: 't1' }), { type: 'addToken', name: 'Bat', crop }).tokens.map((token) => token.id)).toEqual(['t2', 't3']);
  });

  it('moves a token\'s square on its page, and leaves the draft as it is where nothing moved', () => {
    const two = apply(book(), { type: 'addToken', name: 'Wolf', crop: { page: 2, rect: [0, 0, 50, 50] } }, { type: 'addToken', name: 'Bat', crop: { page: 4, rect: [5, 5, 25, 25] } });
    const moved = apply(two, { type: 'moveToken', id: 't1', rect: [100, 120, 180, 200] });
    expect(moved.tokens.map((token) => token.crop)).toEqual([{ page: 2, rect: [100, 120, 180, 200] }, { page: 4, rect: [5, 5, 25, 25] }]);
    expect(apply(moved, { type: 'moveToken', id: 't1', rect: [100, 120, 180, 200] })).toBe(moved);
    expect(apply(moved, { type: 'moveToken', id: 't9', rect: [0, 0, 10, 10] })).toBe(moved);
  });
});
