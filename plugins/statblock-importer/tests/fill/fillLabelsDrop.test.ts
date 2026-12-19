import { describe, expect, it } from 'vitest';
import { TEMPLATE_FORMAT, TEMPLATE_VERSION, type StatblockTemplate } from '../../src/atlasModel/statblocks/model/templateTypes';
import type { SpanId } from '../../src/pipeline/analysisTypes';
import type { LabelPair, RecordReading } from '../../src/textReader/align/readingTypes';
import { templateParts } from '../../src/textReader/align/variantContext';
import { Drafts, fillContext } from '../../src/textReader/fill/drafts';
import { fillLabels } from '../../src/textReader/fill/fillLabels';
import type { VariantMapping } from '../../src/textReader/model/bookMapping';

/** A label read by a joined pattern of two fields, one of which a fix took from it: an invented book of marsh spirits. */

const template: StatblockTemplate = {
  format: TEMPLATE_FORMAT,
  version: TEMPLATE_VERSION,
  id: 'test-fill-drop-k3j7d1',
  fields: [
    { key: 'name', label: 'Name', type: 'text' },
    { key: 'harm_wards', label: 'Harm Wards', type: 'text' },
    { key: 'state_wards', label: 'State Wards', type: 'text' },
  ],
  layout: { maxColumns: 1, blocks: [{ id: 'title000', type: 'title', field: 'name', level: 1 }] },
};

const pair = (value: string, span: SpanId): LabelPair => ({ label: 'warded', printed: 'Warded', value, spans: [span], ordinal: 0, rare: false, beside: false });
const reading = (record: string, page: number, value: string): RecordReading => ({
  record, name: record, nameSpans: [], nameRest: '', slots: [], pairs: [pair(value, `p${page}:s1`)], entries: [], free: [], heads: [], cells: [], columns: [],
});

const variant: VariantMapping = {
  id: 'v1', shape: 'block', templateId: template.id, start: 'Display|14|000000',
  labels: [{ label: 'warded', printed: 'Warded', field: 'harm_wards', score: 1, reason: '', source: 'fix', reader: '{harm_wards, state_wards|join:; }', drop: ['state_wards'] }],
  slots: [], entries: [], rareLabels: [], descriptionLook: null, entryLook: null, restField: null, freeText: null, besideLabels: false, skipped: false,
};

describe('a joined pattern whose second field a fix dropped', () => {
  it('leaves a lone part that belongs to the dropped field unmapped, and still reads the other field', () => {
    const readings = [reading('r1', 1, 'fire; dazed'), reading('r2', 2, 'dazed'), reading('r3', 3, 'fire')];
    const context = fillContext(templateParts(template), variant, new Map(), readings);
    const fill = (at: number): { fields: Record<string, unknown>; unmapped: string[] } => {
      const drafts = new Drafts();
      const unmapped: string[] = [];
      const one = readings[at];
      if (one) fillLabels(context, one, drafts, (_spans, text) => unmapped.push(text));
      return { fields: Object.fromEntries(drafts.all().map((draft) => [draft.key, draft.value])), unmapped };
    };
    expect(fill(1)).toEqual({ fields: {}, unmapped: ['Warded: dazed'] });
    expect(fill(2)).toEqual({ fields: { harm_wards: 'fire' }, unmapped: [] });
    expect(fill(0)).toEqual({ fields: { harm_wards: 'fire' }, unmapped: [] });
  });
});
