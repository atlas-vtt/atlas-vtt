import { describe, expect, it } from 'vitest';
import type { FieldCandidate, RecordResult } from '../../src/textReader/fill/fillTypes';
import { detailDoubt } from '../../src/scanJob/doubtKind';
import { FIVE_E_TEMPLATE_ID, fiveEValues } from '../../src/scanJob/fiveEValues';
import { textStatblocks, type TextRecords } from '../../src/textReader/textStatblocks';

/** A field as the text pipeline hands it on; every value invented. */
function field(key: string, value: FieldCandidate['value'], status: FieldCandidate['status'] = 'ok', sources: FieldCandidate['sources'] = []): FieldCandidate {
  return { key, value, sourceText: String(value), sources, origin: 'label', status, confidence: status === 'ok' ? 1 : 0.5, factors: [] };
}

/** `unmappedText`: what no field took; those that open with a label naming a field of the template are left out (`leftOut`). */
function result(record: string, variant: string, name: string, fields: readonly FieldCandidate[], unmappedText: readonly string[] = [], leftOut: readonly string[] = []): RecordResult {
  return { record, key: `${variant}:${name}:1`, variant, name, fields: Object.fromEntries(fields.map((entry) => [entry.key, entry])), unmapped: [], unmappedText, leftOut, confidence: 1, attention: [], bucket: 'ready' };
}

const READ: TextRecords = {
  order: ['r1', 'r2', 'r3', 'r4'],
  // Results come kind by kind; the book prints the place between the beasts.
  results: [
    result('r1', 'beast', 'Ash Heron', [field('name', 'Ash Heron', 'ok', ['p2:s0']), field('hp', 9, 'ok', ['p2:s2', 'p2:s3', 'p3:s0'])]),
    result('r4', 'beast', 'Reed Warden', [field('name', 'Reed Warden'), field('hp', 'twelve', 'misfit', ['p4:s7']), field('armor', undefined, 'missing', ['p4:s8'])], ['Armor: 3 (woven reeds)', 'A line no field took'], ['Armor: 3 (woven reeds)']),
    result('r3', 'place', 'Fog Bank', [field('name', 'Fog Bank'), field('impulses', 'Drift', 'check')]),
    result('r2', 'beast', 'Glass Lantern', [field('hp', 4)]),
  ],
  places: {
    // Ash Heron's hit points run over two lines and on to the next page, which is not boxed.
    r1: { page: 2, rect: [40, 60, 290, 140], spans: { 'p2:s0': { line: 10, box: [42, 62.4, 120.2, 75] }, 'p2:s2': { line: 11, box: [80.5, 80, 120, 90.5] }, 'p2:s3': { line: 12, box: [42, 92, 60.1, 102] } } },
    r2: { page: 2, rect: [40, 150, 290, 700], continuation: [310, 60, 560, 120], spans: {} },
    r3: { page: 3, rect: [40, 60, 290, 200], spans: {} },
    r4: { page: 4, rect: [310, 60, 560, 300], spans: { 'p4:s7': { line: 40, box: [330, 100, 350, 110] }, 'p4:s8': { line: 41, box: [330, 112, 350, 122] } } },
  },
  templates: { beast: 'builtin:cairn-creature', place: 'builtin:generic-hazard' },
};

describe('the records of a book read by its text', () => {
  it('are its statblocks in the order of the book, boxed on their pages, with their doubts and where on the page each value was read', () => {
    expect(textStatblocks(READ)).toEqual([
      { id: 'statblock-0', page: 2, rect: [40, 60, 290, 140], fields: { name: 'Ash Heron', hp: 9 }, doubts: [], regions: { name: [[42, 62, 121, 75]], hp: [[80, 80, 120, 91], [42, 92, 61, 102]] } },
      { id: 'statblock-1', page: 2, rect: [40, 150, 290, 700], continuation: [310, 60, 560, 120], fields: { hp: 4, name: 'Glass Lantern' }, doubts: [] },
      { id: 'statblock-2', page: 3, rect: [40, 60, 290, 200], fields: { name: 'Fog Bank', impulses: 'Drift' }, doubts: [detailDoubt('field-check', 'impulses')], templateId: 'builtin:generic-hazard' },
      { id: 'statblock-3', page: 4, rect: [310, 60, 560, 300], fields: { name: 'Reed Warden', hp: 'twelve' }, doubts: [detailDoubt('field-misfit', 'hp'), detailDoubt('stray', 'Armor: 3 (woven reeds)')], regions: { hp: [[330, 100, 350, 110]] } },
    ]);
  });

  it('read into the 5E template, hold their values in the shapes the scan reader gives a statblock of that template', () => {
    // The scan reader's reading of the same statblock: the challenge rating as text, the bonuses as printed.
    const scanned = { name: 'Spy', hit_dice: '6d8 − 6', stats: [10, 15, 10, 12, 14, 16], saves: [{ dexterity: 4 }], skillsaves: [{ deception: 5 }, { sleight_of_hand: 4 }], cr: '1' };
    const fields = [field('name', 'Spy'), field('hit_dice', '6d8 − 6'), field('stats', [10, 15, 10, 12, 14, 16], 'ok', ['p1:s4']), field('saves', [{ dexterity: 4 }]), field('skillsaves', [{ deception: 5 }, { sleight_of_hand: 4 }]), field('cr', 1)];
    const spans = { 'p1:s4': { line: 9, box: [40, 120, 280, 132] } } as const;
    const [spy] = textStatblocks({ order: ['r1'], results: [result('r1', 'monster', 'Spy', fields)], places: { r1: { page: 1, rect: [40, 60, 290, 400], spans } }, templates: { monster: FIVE_E_TEMPLATE_ID } });
    expect(spy?.fields).toEqual(fiveEValues(scanned));
    // the saves worked out from the table were read where the scores were
    expect(spy?.regions).toEqual({ stats: [[40, 120, 280, 132]], saves: [[40, 120, 280, 132]] });
    expect(spy?.fields).toMatchObject({ saves: { strength: 0, dexterity: 4, constitution: 0, intelligence: 1, wisdom: 2, charisma: 3 }, skillsaves: { Deception: 5, 'Sleight of Hand': 4 }, hit_dice: '6d8 - 6', cr: '1' });
  });

  it('leave out a record with no place on a page', () => {
    const { r3: _gone, ...places } = READ.places;
    expect(textStatblocks({ ...READ, places }).map((statblock) => statblock.fields.name)).toEqual(['Ash Heron', 'Glass Lantern', 'Reed Warden']);
  });
});
