import { describe, expect, it } from 'vitest';
import type { Rect } from '../../src/geometry/rect';
import { draftOf, type BookDraft } from '../../src/scanJob/book/bookDraft';
import { draftFile, parseDraft } from '../../src/scanJob/book/draftParse';
import { draftReducer, type DraftAction } from '../../src/scanJob/book/draftReducer';
import { boxedId } from '../../src/scanJob/book/ownWork';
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
      included: true,
      worked: true,
      art: { kind: 'vault', path: 'Art/lurker.png' },
      templateId: 'builtin:cairn-creature',
    }]);
  });

  it('adds a statblock it finds anew, not ticked, under an id no statblock or import record has', () => {
    const before: BookDraft = { ...bookWith([read('statblock-0', 2, LEFT, { name: 'Moss Lurker' })]), saved: [{ of: { kind: 'note', id: 'taught-1' }, path: 'Bestiary/Old.md', written: 'w', made: 'm' }] };
    const after = draftReducer(before, teach([read('a', 2, LEFT, { name: 'Moss Lurker' }), read('b', 2, RIGHT, { name: 'Reed Witch' }, [], { templateId: 'builtin:cairn-creature' })]));
    expect(after.statblocks.map((statblock) => [statblock.id, statblock.fields.name, statblock.included, statblock.templateId])).toEqual([
      ['statblock-0', 'Moss Lurker', false, null],
      ['taught-2', 'Reed Witch', false, 'builtin:cairn-creature'],
    ]);
  });

  it('lets a statblock it no longer finds go, but keeps one the user worked on or an import wrote', () => {
    const before = applied(
      { ...bookWith([read('statblock-0', 2, LEFT, { name: 'A' }), read('statblock-1', 2, LOW, { name: 'B' }), read('statblock-2', 3, LEFT, { name: 'C' }), read('statblock-3', 4, LEFT, { name: 'D' })]), saved: [{ of: { kind: 'note', id: 'statblock-2' }, path: 'Bestiary/C.md', written: 'w', made: 'm' }] },
      { type: 'setField', id: 'statblock-1', key: 'name', value: 'Bee' },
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

  it('reads the whole where it found pieces first, and leaves one the user worked on beside it, under its own name', () => {
    const piece: Rect = [40, 300, 290, 400];
    const other: Rect = [40, 60, 290, 290];
    const before = applied(bookWith([read('statblock-0', 2, other, { name: 'Head' }), read('statblock-1', 2, piece, { name: 'Actions', hp: 4 })]), { type: 'setField', id: 'statblock-1', key: 'hp', value: 9 });
    const after = draftReducer(before, teach([read('x', 2, LEFT, { name: 'Moss Lurker', hp: 5 })]));
    expect(after.statblocks.map((statblock) => [statblock.id, statblock.fields, statblock.included])).toEqual([['statblock-0', { name: 'Moss Lurker', hp: 5 }, false], ['statblock-1', { name: 'Actions', hp: 9 }, true]]);
  });

  it('gives a statblock the user worked on to the frame that starts where it did, not to a piece of it that is more alike in size', () => {
    const before = applied(bookWith([read('statblock-0', 2, LEFT, { name: 'Moss Lurker', hp: 4 })]), { type: 'setField', id: 'statblock-0', key: 'hp', value: 9 });
    const after = draftReducer(before, teach([read('x', 2, [40, 60, 290, 280], { name: 'Moss', hp: 5 }), read('y', 2, [40, 130, 290, 400], { name: 'Actions', hp: 6 })]));
    expect(after.statblocks.map((statblock) => [statblock.id, statblock.fields.name, statblock.fields.hp])).toEqual([['statblock-0', 'Moss', 9]]);
  });

  it('gives it to the one that starts where it did of two read under its name, though the other takes up more of its ground', () => {
    const before = applied(bookWith([read('statblock-0', 2, LEFT, { name: 'Moss Lurker', hp: 4 })]), { type: 'setField', id: 'statblock-0', key: 'hp', value: 9 });
    const after = draftReducer(before, teach([read('y', 2, [40, 125, 290, 400], { name: 'Moss Lurker', hp: 6 }), read('x', 2, [40, 60, 290, 250], { name: 'Moss Lurker', hp: 5 })]));
    expect(after.statblocks.map((statblock) => [statblock.id, statblock.rect[1], statblock.fields.hp])).toEqual([['statblock-0', 60, 9]]);
  });

  describe('where a frame from above runs on over a creature the user edited, gave a picture and imported, but never boxed', () => {
    const note = { of: { kind: 'note', id: 'statblock-1' }, path: 'Bestiary/Reed Witch.md', written: 'w', made: 'm' } as const;
    const witch = read('statblock-1', 2, LOW, { name: 'Reed Witch', hp: 30 });
    const own = (found: readonly ReadStatblock[]): BookDraft => applied({ ...bookWith(found), saved: [note] }, { type: 'setField', id: 'statblock-1', key: 'hp', value: 33 }, { type: 'setArt', id: 'statblock-1', art: { kind: 'vault', path: 'Art/witch.png' } });
    const OVER: Rect = [40, 60, 290, 700];
    const both = [read('x', 2, OVER, { name: 'Moss Lurker', hp: 4 })];
    const seen = (draft: BookDraft): unknown => draft.statblocks.map((statblock) => [statblock.id, statblock.fields.name, statblock.fields.hp, statblock.art !== null, statblock.included]);
    const WITCH = ['statblock-1', 'Reed Witch', 33, true, true];

    it('leaves her everything, the creature above found under another name before', () => {
      expect(seen(draftReducer(own([read('statblock-0', 2, [40, 60, 290, 300], { name: 'Actions', hp: 4 }), witch]), teach(both)))).toEqual([['statblock-0', 'Moss Lurker', 4, false, false], WITCH]);
    });

    it('leaves her everything, the creature above missed before, which stands beside her as another', () => {
      const once = draftReducer(own([witch]), teach(both));
      expect(seen(once)).toEqual([['taught-1', 'Moss Lurker', 4, false, false], WITCH]);
      expect(draftReducer(once, teach(both))).toBe(once);
    });

    it('leaves her everything, though she takes up nearly all of that frame', () => {
      const low = read('x', 2, [40, 330, 290, 700], { name: 'Bog Imp', hp: 2 });
      const tall = applied(own([{ ...witch, rect: [40, 400, 290, 700] }]), teach([low]));
      expect(seen(tall)).toEqual([['taught-1', 'Bog Imp', 2, false, false], WITCH]);
    });

    it('leaves her everything when it is a box the user draws around the creature above', () => {
      const before = own([witch]);
      const frame = { parts: [{ page: 2, rect: OVER }] };
      const id = boxedId(before, frame);
      expect(id).toBe('added-1');
      expect(seen(applied(before, { type: 'box', id, frame }))).toEqual([['added-1', undefined, undefined, false, true], WITCH]);
    });
  });

  it('leaves the user\'s values with the creature they stood by when a frame that ran on over two is read as two', () => {
    const both: Rect = [40, 60, 290, 700];
    const before = applied(bookWith([read('statblock-0', 2, both, { name: 'Moss Lurker', hp: 4 })]), { type: 'setField', id: 'statblock-0', key: 'hp', value: 9 });
    // The second, printed below, takes up more of that ground than the first.
    const after = draftReducer(before, teach([read('x', 2, [40, 60, 290, 300], { name: 'Moss Lurker', hp: 4 }), read('y', 2, [40, 320, 290, 700], { name: 'Reed Witch', hp: 30 })]));
    expect(after.statblocks.map((statblock) => [statblock.id, statblock.fields.name, statblock.fields.hp])).toEqual([['statblock-0', 'Moss Lurker', 9], ['taught-1', 'Reed Witch', 30]]);
  });

  it('leaves the user\'s values where they are when the statblock above is read on over theirs', () => {
    const before = applied(bookWith([read('statblock-0', 2, [40, 60, 290, 300], { name: 'Moss Lurker', hp: 4 }), read('statblock-1', 2, [40, 320, 290, 700], { name: 'Reed Witch', hp: 30 })]), { type: 'setField', id: 'statblock-1', key: 'hp', value: 33 });
    const after = draftReducer(before, teach([read('x', 2, [40, 60, 290, 700], { name: 'Moss Lurker', hp: 4 })]));
    expect(after.statblocks.map((statblock) => [statblock.id, statblock.fields.name, statblock.fields.hp])).toEqual([['statblock-0', 'Moss Lurker', 4], ['statblock-1', 'Reed Witch', 33]]);
  });

  it('brings back no statblock the user removed, and does once they box its ground', () => {
    const reading = [read('x', 2, LEFT, { name: 'Moss Lurker' }), read('y', 2, LOW, { name: 'Contents' })];
    const removed = applied(bookWith([]), teach(reading), { type: 'removeStatblock', id: 'taught-2' });
    expect(draftReducer(removed, teach(reading)).statblocks.map((statblock) => statblock.fields.name)).toEqual(['Moss Lurker']);
    expect(parseDraft(JSON.stringify(draftFile(removed)), SHA)).toEqual(removed);
    const boxed = applied(removed, { type: 'box', id: 'added-1', frame: { parts: [{ page: 2, rect: LOW }] } }, teach(reading));
    expect([boxed.statblocks.map((statblock) => [statblock.id, statblock.fields.name, statblock.included]), boxed.removed]).toEqual([[['taught-1', 'Moss Lurker', false], ['added-1', 'Contents', true]], undefined]);
    expect(parseDraft(JSON.stringify(draftFile(boxed)), SHA)?.statblocks).toEqual(boxed.statblocks);
  });

  it('keeps a frame as the user drew it where the reading frames that statblock otherwise', () => {
    const drawn: Rect = [40, 60, 290, 250];
    const before = applied(bookWith([read('statblock-0', 2, LEFT, { name: 'Moss Lurker' })]), { type: 'box', id: 'statblock-0', frame: { parts: [{ page: 2, rect: drawn }] } });
    expect(draftReducer(before, teach([read('x', 2, LEFT, { name: 'Moss Lurker', hp: 5 })])).statblocks).toMatchObject([{ id: 'statblock-0', rect: drawn, fields: { name: 'Moss Lurker', hp: 5 } }]);
  });

  it('keeps a statblock ticked and no longer found while nothing else is read there', () => {
    const before = applied(bookWith([read('statblock-0', 2, LEFT, { name: 'A' }), read('statblock-1', 3, LEFT, { name: 'B' })]), { type: 'toggle', id: 'statblock-0' });
    expect(draftReducer(before, teach([])).statblocks.map((statblock) => statblock.fields.name)).toEqual(['A']);
  });
});

describe('a box drawn where the user worked on a statblock that runs on over the creature boxed', () => {
  it('is a statblock of its own, and leaves the other its values', () => {
    const before = applied(bookWith([read('statblock-0', 2, [40, 60, 290, 700], { name: 'Moss Lurker', hp: 4 })]), { type: 'setField', id: 'statblock-0', key: 'hp', value: 9 });
    const frame = { parts: [{ page: 2, rect: [40, 420, 290, 700] as const }] };
    expect(boxedId(before, frame)).toBe('added-1');
    const after = applied(before, { type: 'box', id: 'added-1', frame });
    expect(after.statblocks.map((statblock) => [statblock.id, statblock.fields.hp])).toEqual([['statblock-0', 9], ['added-1', undefined]]);
  });

  it('is the one above where it reaches down over one the user worked on', () => {
    const before = applied(bookWith([read('statblock-0', 2, [40, 60, 290, 300], { name: 'Moss Lurker' }), read('statblock-1', 2, [40, 320, 290, 700], { name: 'Reed Witch' })]), { type: 'setField', id: 'statblock-1', key: 'hp', value: 33 });
    expect(boxedId(before, { parts: [{ page: 2, rect: [40, 60, 290, 700] }] })).toBe('statblock-0');
  });

  it('is that statblock drawn smaller where it holds its start', () => {
    const before = bookWith([read('statblock-0', 2, LEFT, { name: 'Moss Lurker' })]);
    expect(boxedId(before, { parts: [{ page: 2, rect: [40, 60, 290, 170] }] })).toBe('statblock-0');
  });
});
