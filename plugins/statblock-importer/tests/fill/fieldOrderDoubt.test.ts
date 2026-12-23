import { describe, expect, it } from 'vitest';
import { TEMPLATE_FORMAT, TEMPLATE_VERSION, type StatblockTemplate } from '../../src/atlasModel/statblocks/model/templateTypes';
import type { StatRecord } from '../../src/detect/detectTypes';
import type { RecordReading } from '../../src/textReader/align/readingTypes';
import { templateParts } from '../../src/textReader/align/variantContext';
import { fillContext } from '../../src/textReader/fill/drafts';
import { fillRecord } from '../../src/textReader/fill/fillRecord';
import type { LabelRule, VariantMapping } from '../../src/textReader/model/bookMapping';

/** A value holding a word that names another field before a number: an invented book of marsh spirits. */

const template: StatblockTemplate = {
  format: TEMPLATE_FORMAT,
  version: TEMPLATE_VERSION,
  id: 'test-order-doubt-m4n8p2',
  fields: [
    { key: 'name', label: 'Name', type: 'text' },
    { key: 'senses', label: 'Senses', type: 'text' },
    { key: 'damage_resistances', label: 'Damage Resistances', type: 'text' },
  ],
  layout: { maxColumns: 1, blocks: [{ id: 'title000', type: 'title', field: 'name', level: 1 }] },
};

const SENSES: LabelRule = { label: 'senses', printed: 'Senses', field: 'senses', score: 1, reason: '', source: 'rules' };
const RESISTANCES: LabelRule = { label: 'resistances', printed: 'Resistances', field: 'damage_resistances', score: 1, reason: '', source: 'profile' };

const variant = (labels: readonly LabelRule[]): VariantMapping => ({
  id: 'v1', shape: 'block', templateId: template.id, start: 'Display|14|000000', labels,
  slots: [], entries: [], rareLabels: [], descriptionLook: null, entryLook: null, restField: null, freeText: null, besideLabels: false, skipped: false,
});

const reading: RecordReading = {
  record: 'r1', name: 'Reed Wisp', nameSpans: [], nameRest: '', slots: [], entries: [], free: [], heads: [], cells: [], columns: [],
  pairs: [{ label: 'senses', printed: 'Senses', value: 'Darkvision 55 ft.; resistances 2 miles off', spans: ['p1:s1'], ordinal: 0, rare: false, beside: false }],
};

const record = { id: 'r1', key: 'v1:reed wisp:1', name: 'Reed Wisp', nameSpan: 'p1:s0', pages: [1], anchor: { page: 1, bbox: [0, 0, 1, 1] }, variant: 'v1', shape: 'block', nameLines: [], lines: [], detection: { score: 1, reasons: [] } } as unknown as StatRecord;

/** The sentences the senses value was weighed with. */
function sensesWeighedBy(labels: readonly LabelRule[]): string[] {
  const context = fillContext(templateParts(template), variant(labels), new Map(), [reading]);
  const result = fillRecord(context, record, reading, { usualFields: new Set(), usualLabels: new Set(), sharedNames: new Set() });
  return result.fields.senses?.factors.map((factor) => factor.sentence) ?? [];
}

describe('a value holding a word a field order names', () => {
  it('is doubted for a label the book was read with, and not for one only a known layout\'s field order added', () => {
    expect(sensesWeighedBy([SENSES, RESISTANCES])).toContain('It holds "resistances", another label of this book: two values may have run together.');
    expect(sensesWeighedBy([SENSES, { ...RESISTANCES, fieldOrder: true }]).some((sentence) => sentence.includes('another label'))).toBe(false);
  });
});
