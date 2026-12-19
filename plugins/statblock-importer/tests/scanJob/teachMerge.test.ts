import { describe, expect, it } from 'vitest';
import type { Rect } from '../../src/geometry/rect';
import { draftOf, type BookDraft } from '../../src/scanJob/book/bookDraft';
import { draftFile, parseDraft } from '../../src/scanJob/book/draftParse';
import { draftReducer, type DraftAction } from '../../src/scanJob/book/draftReducer';
import { parseDoubt } from '../../src/scanJob/doubtKind';
import type { ReadStatblock, StatblockFields } from '../../src/scanJob/scanJobTypes';
import { bookPdf } from './scanFixtures';

const SHA = 'c'.repeat(64);

function read(id: string, page: number, rect: Rect, fields: StatblockFields, flags: readonly string[] = [], more: Partial<ReadStatblock> = {}): ReadStatblock {
  return { id, page, rect, fields, doubts: flags.map(parseDoubt), ...more };
}

const LEFT: Rect = [40, 60, 290, 400];
const RIGHT: Rect = [320, 60, 570, 400];
const LOW: Rect = [40, 420, 290, 700];

function bookWith(statblocks: readonly ReadStatblock[]): BookDraft {
  return draftOf(bookPdf(SHA, 'Bestiary.pdf', 10), statblocks, { templateId: null, createMode: 'with', folder: 'Bestiary' });
}

function applied(draft: BookDraft, ...actions: DraftAction[]): BookDraft {
  return actions.reduce(draftReducer, draft);
}

const teach = (statblocks: readonly ReadStatblock[], template: string | null = null, adopt = false): DraftAction => ({ type: 'teach', statblocks, template, adopt });

describe('a book read again through what the user taught', () => {
  it('keeps the id of a statblock read again on its ground and what the user made of it, and takes the rest from the new reading', () => {
    const before = applied(
      bookWith([read('statblock-0', 2, LEFT, { name: 'Moss Lurker', hp: 4, speed: 30 }, ['field-check:hp'])]),
      { type: 'setField', id: 'statblock-0', key: 'hp', value: 9 },
      { type: 'resetField', id: 'statblock-0', key: 'speed' },
      { type: 'setFields', id: 'statblock-0', values: { name: 'Moss Lurker', hp: 9 } },
      { type: 'acceptDoubts', id: 'statblock-0', flags: ['field-check:hp'] },
      { type: 'setArt', id: 'statblock-0', art: { kind: 'vault', path: 'Art/lurker.png' } },
      { type: 'toggle', id: 'statblock-0' },
      { type: 'chooseTemplate', id: 'statblock-0', templateId: 'builtin:cairn-creature' },
    );
    const after = draftReducer(before, teach([read('statblock-7', 2, [42, 58, 292, 404], { name: 'Moss Lurker', hp: 5, speed: 35, armor: 1 }, ['stray:Tier'])]));
    expect(after.statblocks).toEqual([{
      id: 'statblock-0',
      page: 2,
      rect: [42, 58, 292, 404],
      read: { name: 'Moss Lurker', hp: 5, speed: 35, armor: 1 },
      fields: { name: 'Moss Lurker', hp: 9, armor: 1 },
      doubts: [parseDoubt('stray:Tier')],
      accepted: ['field-check:hp'],
      included: false,
      art: { kind: 'vault', path: 'Art/lurker.png' },
      templateId: 'builtin:cairn-creature',
    }]);
  });

  it('adds a statblock it finds anew, ticked, under an id no statblock or import record has', () => {
    const before: BookDraft = { ...bookWith([read('statblock-0', 2, LEFT, { name: 'Moss Lurker' })]), saved: [{ of: { kind: 'note', id: 'taught-1' }, path: 'Bestiary/Old.md', written: 'w', made: 'm' }] };
    const after = draftReducer(before, teach([read('a', 2, LEFT, { name: 'Moss Lurker' }), read('b', 2, RIGHT, { name: 'Reed Witch' }, [], { templateId: 'builtin:cairn-creature' })]));
    expect(after.statblocks.map((statblock) => [statblock.id, statblock.fields.name, statblock.included, statblock.templateId])).toEqual([
      ['statblock-0', 'Moss Lurker', true, null],
      ['taught-2', 'Reed Witch', true, 'builtin:cairn-creature'],
    ]);
  });

  it('lets a statblock it no longer finds go, but keeps one the user worked on or an import wrote', () => {
    const before = applied(
      { ...bookWith([read('statblock-0', 2, LEFT, { name: 'A' }), read('statblock-1', 2, LOW, { name: 'B' }), read('statblock-2', 3, LEFT, { name: 'C' }), read('statblock-3', 4, LEFT, { name: 'D' })]), saved: [{ of: { kind: 'note', id: 'statblock-2' }, path: 'Bestiary/C.md', written: 'w', made: 'm' }] },
      { type: 'setField', id: 'statblock-1', key: 'name', value: 'Bee' },
      { type: 'toggle', id: 'statblock-3' },
    );
    const after = draftReducer(before, teach([read('x', 2, LEFT, { name: 'A' })]));
    expect(after.statblocks.map((statblock) => [statblock.id, statblock.fields.name])).toEqual([['statblock-0', 'A'], ['statblock-1', 'Bee'], ['statblock-2', 'C']]);
  });

  it('takes a statblock that shares less than half its ground with one of the draft for another', () => {
    const before = bookWith([read('statblock-0', 2, LEFT, { name: 'A' })]);
    const after = draftReducer(before, teach([read('x', 2, [40, 300, 290, 640], { name: 'A' })]));
    expect(after.statblocks.map((statblock) => statblock.id)).toEqual(['taught-1']);
  });

  it('changes nothing when the same reading is laid over again, and lays the statblocks out in the book\'s order', () => {
    const reading = [read('x', 3, LEFT, { name: 'C' }), read('y', 2, RIGHT, { name: 'B' }), read('z', 2, LOW, { name: 'A2' }), read('w', 2, LEFT, { name: 'A' })];
    const once = draftReducer(bookWith([]), teach(reading));
    expect(once.statblocks.map((statblock) => statblock.fields.name)).toEqual(['A', 'A2', 'B', 'C']);
    expect(draftReducer(once, teach(reading))).toBe(once);
  });

  it('keeps every part of a statblock set in parts, across a save of the draft to its file', () => {
    const later = { page: 3, rect: [40, 60, 290, 200] as Rect };
    const after = draftReducer(bookWith([]), teach([read('x', 2, LOW, { name: 'Split' }, [], { continuation: RIGHT, furtherParts: [later] })]));
    expect(after.statblocks[0]).toMatchObject({ continuation: RIGHT, furtherParts: [later] });
    expect(parseDraft(JSON.stringify(draftFile(after)), SHA)?.statblocks).toEqual(after.statblocks);
    expect(draftReducer(after, teach([read('x', 2, LOW, { name: 'Split' }, [], { continuation: RIGHT, furtherParts: [later] })]))).toBe(after);
  });

  it('brings a game system\'s templates when the book was set to it: the one most was read into is the draft\'s, and each statblock takes its kind\'s', () => {
    const before = applied(
      draftOf(bookPdf(SHA, 'Bestiary.pdf', 10), [read('a', 2, LEFT, { name: 'Goblin' }), read('b', 4, LEFT, { name: 'Spiked pit' })], { templateId: 'builtin:cairn-creature', createMode: 'new', folder: 'Bestiary' }),
      { type: 'chooseTemplate', id: 'b', templateId: 'builtin:cairn-creature' },
    );
    expect(before.statblocks.map((statblock) => statblock.templateId)).toEqual([null, 'builtin:cairn-creature']);
    const reading = [read('x', 2, LEFT, { name: 'Goblin' }), read('y', 4, LEFT, { name: 'Spiked pit' }, [], { templateId: 'builtin:pf2e-hazard' })];
    const after = draftReducer(before, teach(reading, 'builtin:pf2e-creature', true));
    expect([after.templateId, after.createMode]).toEqual(['builtin:pf2e-creature', 'extended']);
    expect(after.statblocks.map((statblock) => [statblock.fields.name, statblock.templateId])).toEqual([['Goblin', null], ['Spiked pit', 'builtin:pf2e-hazard']]);
    expect(draftReducer(after, teach(reading, 'builtin:pf2e-creature'))).toBe(after);
  });

  it('keys a statblock found anew for the template its kind was read into, though most of the book was read into another this time', () => {
    const before = draftOf(bookPdf(SHA, 'Bestiary.pdf', 10), [read('a', 2, LEFT, { name: 'Goblin' })], { templateId: 'builtin:pf2e-creature', createMode: 'extended', folder: 'Bestiary' });
    const after = draftReducer(before, teach([read('x', 2, LEFT, { name: 'Goblin' }, [], { templateId: 'builtin:pf2e-creature' }), read('y', 4, LEFT, { name: 'Spiked pit' }), read('z', 5, LEFT, { name: 'Rockfall' })], 'builtin:pf2e-hazard'));
    expect(after.templateId).toBe('builtin:pf2e-creature');
    expect(after.statblocks.map((statblock) => [statblock.fields.name, statblock.templateId])).toEqual([['Goblin', null], ['Spiked pit', 'builtin:pf2e-hazard'], ['Rockfall', 'builtin:pf2e-hazard']]);
  });

  it('keeps the value a user confirmed while a new reading reads it otherwise, a confirmed empty value empty, and carries each statblock\'s kind into the draft file', () => {
    const before = bookWith([read('a', 2, LEFT, { name: 'Goblin', speed: '30 ft.' }), read('b', 4, LEFT, { name: 'Ogre', speed: '40 ft.' })]);
    const pins = [{ statblock: { parts: [{ page: 2, rect: [41, 61, 291, 401] as Rect }] }, key: 'speed' }, { statblock: { parts: [{ page: 4, rect: LEFT }] }, key: 'armor' }];
    const reading = [read('x', 2, LEFT, { name: 'Goblin', speed: '30 ft., climb 30 ft.' }, [], { kind: 'creature' }), read('y', 4, LEFT, { name: 'Ogre', speed: '40 ft., swim 10 ft.', armor: 11 }, [], { kind: 'creature' })];
    const after = draftReducer(before, { type: 'teach', statblocks: reading, template: null, pins });
    expect(after.statblocks.map((statblock) => [statblock.fields.speed, statblock.fields.armor, statblock.kind])).toEqual([['30 ft.', undefined, 'creature'], ['40 ft., swim 10 ft.', undefined, 'creature']]);
    expect(parseDraft(JSON.stringify(draftFile(after)), SHA)?.statblocks.map((statblock) => statblock.kind)).toEqual(['creature', 'creature']);
  });
});
