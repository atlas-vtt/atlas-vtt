import { describe, expect, it } from 'vitest';
import { BX_CREATURE } from '../../src/atlasModel/statblocks/presets/bxCreature';
import type { StatRecord } from '../../src/detect/detectTypes';
import type { RecordReading } from '../../src/textReader/align/readingTypes';
import { templateParts } from '../../src/textReader/align/variantContext';
import { fillContext } from '../../src/textReader/fill/drafts';
import { fillRecord, namedKey } from '../../src/textReader/fill/fillRecord';
import { nextCheck } from '../../src/textReader/teach/fixes/nextCheck';
import type { VariantMapping } from '../../src/textReader/model/bookMapping';

const variant: VariantMapping = {
  id: 'v', shape: 'block', templateId: BX_CREATURE.template.id, start: '', labels: [], slots: [], entries: [], rareLabels: [],
  descriptionLook: null, entryLook: null, restField: null, freeText: null, besideLabels: true, skipped: false,
};

describe('a line no field took', () => {
  const context = fillContext(templateParts(BX_CREATURE.template), variant, new Map());

  it('is a value left out where it opens with a label naming a field of the template', () => {
    expect(['Movement: 40', 'Morale: 9 (12 in lair)', 'Hit Points: 4d8 + 2'].map((text) => namedKey(context, text))).toEqual(['movement', 'morale', 'hp']);
  });

  it('is only shown where the template has no field for it, or it opens with no label', () => {
    const texts = ['Temper: Sullen, curious', 'Song: Hums low', 'Small Fey—Wary—Fickle', '(natural armor)', 'A long line with: a colon far in it'];
    expect(texts.map((text) => namedKey(context, text))).toEqual([null, null, null, null, null]);
  });

  it('leads the user to the field it names where that field holds nothing: teaching asks about it', () => {
    const reading: RecordReading = {
      record: 'r1', name: 'Fen Wisp', nameSpans: [], nameRest: '', slots: [], entries: [], free: [], heads: [], cells: [], columns: [],
      pairs: [{ label: 'movement', printed: 'Movement', value: '40', spans: ['p1:s1'], ordinal: 0, rare: false, beside: false }],
    };
    const record = { id: 'r1', key: 'v:fen wisp:1', name: 'Fen Wisp', variant: 'v' } as unknown as StatRecord;
    const result = fillRecord(context, record, reading, { usualFields: new Set(), usualLabels: new Set(), sharedNames: new Set() });
    const frame = { parts: [{ page: 1, rect: [0, 0, 100, 100] as const }] };
    const shown = { id: 'statblock-1', page: 1, rect: [0, 0, 100, 100] as const, fields: { name: 'Fen Wisp' }, doubts: [] };
    expect(result.leftOut).toEqual(['Movement: 40']);
    expect(nextCheck([{ frame, record, result, shown }], [], () => 'v', new Set()).unsure.map((each) => [each.key, each.why])).toEqual([['movement', 'empty']]);
  });

  it('is no value left out where the book\'s layout says its label fills no field: it is neither missing nor asked about', () => {
    const mapped: VariantMapping = { ...variant, labels: [{ label: 'movement', printed: 'Movement', field: null, score: 1, reason: '"Movement" fills no field in this known layout.', source: 'profile' }] };
    const reading: RecordReading = {
      record: 'r1', name: 'Fen Wisp', nameSpans: [], nameRest: '', slots: [], entries: [], free: [], heads: [], cells: [], columns: [],
      pairs: [{ label: 'movement', printed: 'Movement', value: '40', spans: ['p1:s1'], ordinal: 0, rare: false, beside: false }],
    };
    const record = { id: 'r1', key: 'v:fen wisp:1', name: 'Fen Wisp', variant: 'v' } as unknown as StatRecord;
    const result = fillRecord(fillContext(templateParts(BX_CREATURE.template), mapped, new Map()), record, reading, { usualFields: new Set(), usualLabels: new Set(), sharedNames: new Set() });
    const frame = { parts: [{ page: 1, rect: [0, 0, 100, 100] as const }] };
    const shown = { id: 'statblock-1', page: 1, rect: [0, 0, 100, 100] as const, fields: { name: 'Fen Wisp' }, doubts: [] };
    expect([result.unmappedText, result.leftOut, result.fields.movement]).toEqual([['Movement: 40'], [], undefined]);
    expect(nextCheck([{ frame, record, result, shown }], [], () => 'v', new Set()).unsure).toEqual([]);
  });
});
