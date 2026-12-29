import { describe, expect, it } from 'vitest';
import type { Rect } from '../../src/geometry/rect';
import { draftOf, type BookDraft } from '../../src/scanJob/book/bookDraft';
import { draftFile, parseDraft } from '../../src/scanJob/book/draftParse';
import { draftReducer, type DraftAction } from '../../src/scanJob/book/draftReducer';
import { framedBy, type Place } from '../../src/scanJob/book/ground';
import { newId, workOf } from '../../src/scanJob/book/ownWork';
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
  it('takes what is read, of a statblock it has and of a new one, as text, and the user\u2019s own Markdown as theirs', () => {
    const before = applied(bookWith([read('statblock-0', 2, LEFT, { name: 'Moss Lurker', notes: 'plain' })]), { type: 'setField', id: 'statblock-0', key: 'lair', value: '**wet** [[Cave]]' });
    const printed = { name: '*Moss* Lurker', notes: '![[Secret]] <% x %>' };
    const after = draftReducer(before, teach([read('statblock-0', 2, LEFT, printed), read('statblock-1', 3, LEFT, printed)]));
    const text = { name: '\\*Moss\\* Lurker', notes: '!\\[\\[Secret\\]\\] \\<\\% x %\\>' };
    expect(after.statblocks.map(({ fields }) => fields)).toEqual([{ ...text, lair: '**wet** [[Cave]]' }, text]);
    expect(draftReducer(after, teach([read('statblock-0', 2, LEFT, printed), read('statblock-1', 3, LEFT, printed)]))).toBe(after);
  });

  it('keeps the id and the frame of a statblock the user worked on and what they made of it, and takes the values from the new reading of it', () => {
    const before = applied(
      bookWith([read('statblock-0', 2, LEFT, { name: 'Moss Lurker', hp: 4, speed: 30 }, ['field-check:hp'])]),
      { type: 'setField', id: 'statblock-0', key: 'hp', value: 9 },
      { type: 'resetField', id: 'statblock-0', key: 'speed' },
      { type: 'setFields', id: 'statblock-0', values: { name: 'Moss Lurker', hp: 9 } },
      { type: 'acceptDoubts', id: 'statblock-0', flags: ['field-check:hp'] },
      { type: 'setArt', id: 'statblock-0', art: { kind: 'vault', path: 'Art/lurker.png' } },
      { type: 'chooseTemplate', id: 'statblock-0', templateId: 'builtin:cairn-creature' },
    );
    const after = draftReducer(before, teach([read('statblock-7', 2, [42, 58, 292, 404], { name: 'Moss Lurker', hp: 5, speed: 35, armor: 1 }, ['field-check:hp', 'stray:Tier'])]));
    expect(after.statblocks).toEqual([{
      id: 'statblock-0',
      page: 2,
      rect: LEFT,
      read: { name: 'Moss Lurker', hp: 5, speed: 35, armor: 1 },
      fields: { name: 'Moss Lurker', hp: 9, armor: 1 },
      // The hit points are read otherwise than when the user found them right.
      doubts: ['field-check:hp', 'stray:Tier'].map(parseDoubt),
      included: true,
      worked: true,
      art: { kind: 'vault', path: 'Art/lurker.png' },
      templateId: 'builtin:cairn-creature',
    }]);
  });

  it('leaves a doubt accepted that is still about the value the user found right', () => {
    const doubted = (armor: number): ReadStatblock[] => [read('statblock-0', 2, LEFT, { name: 'Moss Lurker', hp: 4, armor }, ['field-check:hp'])];
    const accepted = applied(bookWith(doubted(1)), { type: 'acceptDoubts', id: 'statblock-0', flags: ['field-check:hp'] });
    expect(draftReducer(accepted, teach(doubted(2))).statblocks[0]).toMatchObject({ fields: { armor: 2 }, accepted: ['field-check:hp'] });
  });

  it('leaves it accepted once the user goes back to before the value was read otherwise', () => {
    const doubted = (hp: number): ReadStatblock[] => [read('statblock-0', 2, LEFT, { name: 'Moss Lurker', hp }, ['field-check:hp'])];
    const accepted = applied(bookWith(doubted(4)), { type: 'acceptDoubts', id: 'statblock-0', flags: ['field-check:hp'] });
    const otherwise = draftReducer(accepted, teach(doubted(5)));
    expect(otherwise.statblocks[0]?.accepted).toBeUndefined();
    const back = applied(otherwise, { type: 'restore', work: workOf(accepted), again: true }, teach(doubted(4)));
    expect(back.statblocks).toEqual(accepted.statblocks);
  });

  it('shows of a statblock that is back in its frame before the reading no place of what was read in the other', () => {
    const before = bookWith([read('statblock-0', 2, LEFT, { name: 'Moss Lurker', hp: 4 })]);
    const drawn = applied(before, { type: 'box', id: 'statblock-0', frame: { parts: [{ page: 2, rect: [40, 20, 290, 400] }] } }, teach([read('x', 2, [40, 20, 290, 400], { name: 'Bog Imp' }, [], { of: 'statblock-0', regions: { name: [[42, 22, 90, 36]] } })]));
    const back = draftReducer(drawn, { type: 'restore', work: workOf(before, 'statblock-0'), again: true });
    expect([back.statblocks[0]?.rect, back.statblocks[0]?.regions]).toEqual([LEFT, undefined]);
  });

  it('adds a statblock it finds anew, not ticked, under an id no statblock or import record has', () => {
    const before: BookDraft = { ...bookWith([read('statblock-0', 2, LEFT, { name: 'Moss Lurker' })]), saved: [{ of: { kind: 'note', id: 'at-3-320-60' }, path: 'Bestiary/Old.md', written: 'w', made: 'm' }] };
    const after = draftReducer(before, teach([read('a', 2, LEFT, { name: 'Moss Lurker' }), read('b', 2, RIGHT, { name: 'Reed Witch' }, [], { templateId: 'builtin:cairn-creature' })]));
    expect(after.statblocks.map((statblock) => [statblock.id, statblock.fields.name, statblock.included, statblock.templateId])).toEqual([
      ['statblock-0', 'Moss Lurker', false, null],
      ['at-3-320-60-2', 'Reed Witch', false, 'builtin:cairn-creature'],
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

  it('takes a statblock that starts elsewhere for another, whatever ground they share and though it has that one\'s name', () => {
    const before = bookWith([read('statblock-0', 2, LEFT, { name: 'A' })]);
    const after = draftReducer(before, teach([read('x', 2, [40, 300, 290, 640], { name: 'A' })]));
    expect(after.statblocks.map((statblock) => statblock.id)).toEqual(['at-3-40-300']);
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
    const pins = [{ statblock: { id: 'a', parts: [{ page: 2, rect: [41, 61, 291, 401] as Rect }] }, key: 'speed' }, { statblock: { id: 'b', parts: [{ page: 4, rect: LEFT }] }, key: 'armor' }];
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

  it('reads into a statblock the user worked on what starts where it does, and shows nothing else that starts on its ground', () => {
    const before = applied(bookWith([read('statblock-0', 2, LEFT, { name: 'Moss Lurker', hp: 4 })]), { type: 'setField', id: 'statblock-0', key: 'hp', value: 9 });
    const after = draftReducer(before, teach([read('y', 2, [40, 125, 290, 400], { name: 'Moss Lurker', hp: 6 }), read('x', 2, [40, 60, 290, 250], { name: 'Moss', hp: 5 })]));
    expect(after.statblocks.map((statblock) => [statblock.id, statblock.rect, statblock.fields])).toEqual([['statblock-0', LEFT, { name: 'Moss', hp: 9 }]]);
  });

  it('tells a creature by the line its name stands on, where that is known, and not by a frame that starts close to it', () => {
    const named = (id: string, rect: Rect, name: Rect): ReadStatblock => read(id, 2, rect, { name: id }, [], { regions: { name: [name] } });
    const before = applied(bookWith([named('Bat', [40, 60, 290, 200], [42, 62, 90, 76])]), { type: 'setField', id: 'Bat', key: 'hp', value: 9 });
    const seen = (now: ReadStatblock): unknown => draftReducer(before, teach([now])).statblocks.map((statblock) => [statblock.id, statblock.fields.name]);
    expect(seen(named('Bat, giant', [40, 30, 290, 200], [42, 61, 120, 77]))).toEqual([['Bat', 'Bat, giant']]);
    expect(seen(named('Ant', [40, 30, 290, 200], [42, 32, 90, 46]))).toEqual([['at-3-40-30', 'Ant'], ['Bat', 'Bat']]);
  });

  describe('where a frame from above, or from the column beside it, runs on over a creature that holds work of any one kind', () => {
    const witch = read('statblock-1', 2, LOW, { name: 'Reed Witch', hp: 30 }, ['field-check:hp']);
    const note = { of: { kind: 'note', id: 'statblock-1' }, path: 'Bestiary/Reed Witch.md', written: 'w', made: 'm' } as const;
    const work: Readonly<Record<string, (draft: BookDraft) => BookDraft>> = {
      'a value typed': (draft) => applied(draft, { type: 'setField', id: 'statblock-1', key: 'hp', value: 33 }),
      art: (draft) => applied(draft, { type: 'setArt', id: 'statblock-1', art: { kind: 'vault', path: 'Art/witch.png' } }),
      'a tick set by hand': (draft) => applied(draft, { type: 'toggle', id: 'statblock-1' }),
      'a box': (draft) => applied(draft, { type: 'box', id: 'statblock-1', frame: { parts: [{ page: 2, rect: LOW }] } }),
      'a note an import wrote': (draft) => ({ ...draft, saved: [note] }),
      'a doubt found right': (draft) => applied(draft, { type: 'acceptDoubts', id: 'statblock-1', flags: ['field-check:hp'] }),
    };
    const over: Readonly<Record<string, ReadStatblock>> = {
      'from above': read('x', 2, [40, 60, 290, 700], { name: 'Moss Lurker', hp: 4 }),
      'from above under her own name': read('x', 2, [40, 60, 290, 700], { name: 'Reed Witch', hp: 4 }),
      'from a little above': read('x', 2, [40, 350, 290, 700], { name: 'Bog Imp', hp: 4 }),
      'from the column beside it': read('x', 2, [320, 60, 570, 760], { name: 'Moss Lurker', hp: 4 }, [], { continuation: LOW }),
      'over both columns': read('x', 2, [330, 415, 570, 760], { name: 'Moss Lurker', hp: 4 }, [], { furtherParts: [{ page: 2, rect: LOW }] }),
    };
    for (const [kind, by] of Object.entries(work)) for (const [where, lurker] of Object.entries(over)) {
      it(`leaves it everything (${kind}; ${where}), and shows the other beside it, not ticked`, () => {
        const before = by(bookWith([witch]));
        const her = before.statblocks[0];
        const after = draftReducer(before, teach([lurker]));
        expect(after.statblocks.find(({ id }) => id === 'statblock-1')).toEqual(her);
        expect(after.statblocks.filter(({ id }) => id !== 'statblock-1').map((statblock) => [statblock.fields, statblock.included])).toEqual([[lurker.fields, false]]);
        expect(draftReducer(after, teach([lurker]))).toBe(after);
      });
    }
  });

  it('shows the second creature a frame ran on over once the user draws that frame in', () => {
    const both: Rect = [40, 60, 290, 700];
    const before = applied(bookWith([read('statblock-0', 2, both, { name: 'Moss Lurker', hp: 4 })]), { type: 'setField', id: 'statblock-0', key: 'hp', value: 9 });
    const framed = applied(before, { type: 'box', id: 'statblock-0', frame: { parts: [{ page: 2, rect: [40, 60, 290, 300] }] } });
    const after = draftReducer(framed, teach([read('x', 2, [40, 60, 290, 300], { name: 'Moss Lurker', hp: 4 }), read('y', 2, [40, 320, 290, 700], { name: 'Reed Witch', hp: 30 })]));
    expect(after.statblocks.map((statblock) => [statblock.id, statblock.fields.name, statblock.fields.hp])).toEqual([['statblock-0', 'Moss Lurker', 9], ['at-3-40-320', 'Reed Witch', 30]]);
  });

  it('leaves the user\'s values where they are when the statblock above is read on over theirs', () => {
    const before = applied(bookWith([read('statblock-0', 2, [40, 60, 290, 300], { name: 'Moss Lurker', hp: 4 }), read('statblock-1', 2, [40, 320, 290, 700], { name: 'Reed Witch', hp: 30 })]), { type: 'setField', id: 'statblock-1', key: 'hp', value: 33 });
    const after = draftReducer(before, teach([read('x', 2, [40, 60, 290, 700], { name: 'Moss Lurker', hp: 4 })]));
    expect(after.statblocks.map((statblock) => [statblock.id, statblock.fields.name, statblock.fields.hp])).toEqual([['statblock-0', 'Moss Lurker', 4], ['statblock-1', 'Reed Witch', 33]]);
  });

  it('brings back no statblock the user removed, and does once they box its ground', () => {
    const reading = [read('x', 2, LEFT, { name: 'Moss Lurker' }), read('y', 2, LOW, { name: 'Contents' })];
    const removed = applied(bookWith([]), teach(reading), { type: 'removeStatblock', id: 'at-3-40-420' });
    expect(draftReducer(removed, teach(reading)).statblocks.map((statblock) => statblock.fields.name)).toEqual(['Moss Lurker']);
    expect(parseDraft(JSON.stringify(draftFile(removed)), SHA)).toEqual(removed);
    const boxed = applied(removed, { type: 'box', id: 'added-1', frame: { parts: [{ page: 2, rect: LOW }] } }, teach(reading));
    expect([boxed.statblocks.map((statblock) => [statblock.id, statblock.fields.name, statblock.included]), boxed.removed]).toEqual([[['at-3-40-60', 'Moss Lurker', false], ['added-1', 'Contents', true]], undefined]);
    expect(parseDraft(JSON.stringify(draftFile(boxed)), SHA)?.statblocks).toEqual(boxed.statblocks);
  });

  it('keeps a frame as the user drew it where the reading frames that statblock otherwise', () => {
    const drawn: Rect = [40, 60, 290, 250];
    const before = applied(bookWith([read('statblock-0', 2, LEFT, { name: 'Moss Lurker' })]), { type: 'box', id: 'statblock-0', frame: { parts: [{ page: 2, rect: drawn }] } });
    expect(draftReducer(before, teach([read('x', 2, LEFT, { name: 'Moss Lurker', hp: 5 })])).statblocks).toMatchObject([{ id: 'statblock-0', rect: drawn, fields: { name: 'Moss Lurker', hp: 5 } }]);
  });

  it('takes a statblock ticked with all the others for no work: it goes where something else is read, and its tick goes to nothing else', () => {
    const before = applied(bookWith([read('statblock-0', 2, LOW, { name: 'Actions' }), read('statblock-1', 3, LEFT, { name: 'B' })]), { type: 'tickAll', included: true });
    const after = draftReducer(before, teach([read('x', 2, [40, 300, 290, 700], { name: 'Reed Witch' })]));
    expect(after.statblocks.map((statblock) => [statblock.fields.name, statblock.included])).toEqual([['Reed Witch', false], ['B', true]]);
  });

  it('gives the statblock a reading says it is of what was read, in the frame that reading had', () => {
    const drawn: Rect = [40, 60, 290, 700];
    const before = applied(bookWith([]), { type: 'box', id: 'at-3-40-60', drawn: true, frame: { parts: [{ page: 2, rect: drawn }] } });
    const both = [read('x', 2, LEFT, { name: 'Moss Lurker' }, [], { of: 'at-3-40-60' }), read('y', 2, LOW, { name: 'Reed Witch' })];
    const after = draftReducer(before, teach(both));
    expect(after.statblocks.map((statblock) => [statblock.id, statblock.rect, statblock.fields.name, statblock.included])).toEqual([['at-3-40-60', LEFT, 'Moss Lurker', true], ['at-3-40-420', LOW, 'Reed Witch', false]]);
  });
});

describe('a box the user draws', () => {
  const boxAt = (draft: BookDraft, rect: Rect, firstLine: Rect | null = null): BookDraft => {
    const frame: Place = { parts: [{ page: 2, rect }], ...(firstLine ? { name: firstLine } : {}) };
    return draftReducer(draft, { type: 'box', id: framedBy(draft.statblocks, frame)?.id ?? newId(draft, frame), frame });
  };
  const seen = (draft: BookDraft): unknown => draft.statblocks.map((statblock) => [statblock.id, statblock.rect, statblock.fields.hp]);

  it('is a statblock of its own where another name stands first in it, and leaves the one it runs on over its work', () => {
    const before = applied(bookWith([read('statblock-1', 2, LOW, { name: 'Reed Witch', hp: 30 })]), { type: 'toggle', id: 'statblock-1' });
    expect(seen(boxAt(before, [40, 60, 290, 700]))).toEqual([['at-3-40-60', [40, 60, 290, 700], undefined], ['statblock-1', LOW, 30]]);
  });

  it('is one of its own below the start of one the user worked on, which keeps its frame', () => {
    const before = applied(bookWith([read('statblock-0', 2, [40, 60, 290, 700], { name: 'Moss Lurker', hp: 4 })]), { type: 'setField', id: 'statblock-0', key: 'hp', value: 9 });
    expect(seen(boxAt(before, LOW))).toEqual([['statblock-0', [40, 60, 290, 700], 9], ['at-3-40-420', LOW, undefined]]);
  });

  it('frames anew the statblock whose name is its first line, from however far above it is drawn, and none where a line stands over that name', () => {
    const name: Rect = [42, 142, 120, 156];
    const before = applied(bookWith([read('statblock-0', 2, [40, 140, 290, 400], { name: 'Moss Lurker', hp: 4 }, [], { regions: { name: [name] } })]), { type: 'setField', id: 'statblock-0', key: 'hp', value: 9 });
    expect(seen(boxAt(before, [36, 60, 294, 410], [42, 143, 200, 155]))).toEqual([['statblock-0', [36, 60, 294, 410], 9]]);
    expect(seen(boxAt(before, [36, 122, 294, 410], [42, 126, 200, 138]))).toEqual([['at-3-36-122', [36, 122, 294, 410], undefined], ['statblock-0', [40, 140, 290, 400], 9]]);
  });

  it('is one of its own where it starts a few points over a statblock worked on, at another name', () => {
    const before = applied(bookWith([read('statblock-0', 2, [50, 100, 200, 200], { name: 'Moss Lurker', hp: 4 }, [], { regions: { name: [[54, 102, 130, 112]] } })]), { type: 'setField', id: 'statblock-0', key: 'hp', value: 9 });
    expect(seen(boxAt(before, [50, 89, 200, 180], [54, 90, 140, 99]))).toEqual([['at-3-50-89', [50, 89, 200, 180], undefined], ['statblock-0', [50, 100, 200, 200], 9]]);
  });

  it('frames anew, where the page has no words, the statblock that starts in it right under its top, and none that starts above it', () => {
    const before = applied(bookWith([read('statblock-0', 2, [50, 100, 200, 150], { name: 'Moss Lurker', hp: 4 })]), { type: 'setField', id: 'statblock-0', key: 'hp', value: 9 });
    expect(seen(boxAt(before, [46, 70, 210, 160]))).toEqual([['statblock-0', [46, 70, 210, 160], 9]]);
    expect(seen(boxAt(before, [50, 155, 200, 260]))).toEqual([['statblock-0', [50, 100, 200, 150], 9], ['at-3-50-155', [50, 155, 200, 260], undefined]]);
  });

  it('takes the place of what was found in it and nobody worked on, and leaves one that starts above it', () => {
    const before = bookWith([read('statblock-0', 2, [40, 60, 290, 460], { name: 'Moss Lurker', hp: 4 }), read('statblock-1', 2, [40, 500, 290, 700], { name: 'Reactions', hp: 3 })]);
    expect(seen(boxAt(before, LOW))).toEqual([['statblock-0', [40, 60, 290, 460], 4], ['at-3-40-420', LOW, undefined]]);
  });
});
