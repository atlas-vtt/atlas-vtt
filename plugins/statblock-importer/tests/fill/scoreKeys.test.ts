import { describe, expect, it } from 'vitest';
import { FIVE_E_2014_MONSTER } from '../../src/atlasModel/statblocks/presets/fiveE2014';
import type { RecordReading } from '../../src/textReader/align/readingTypes';
import { templateParts } from '../../src/textReader/align/variantContext';
import { Drafts, fillContext } from '../../src/textReader/fill/drafts';
import { fillScores } from '../../src/textReader/fill/fillScores';
import type { VariantMapping } from '../../src/textReader/model/bookMapping';

const VARIANT: VariantMapping = {
  id: 'v', shape: 'block', templateId: 't', start: '', labels: [], slots: [], entries: [], rareLabels: [],
  descriptionLook: null, entryLook: null, restField: null, freeText: null, besideLabels: false, skipped: false,
};

function reading(cells: RecordReading['cells']): RecordReading {
  return { record: 'r', name: 'Invented', nameSpans: [], nameRest: '', slots: [], pairs: [], entries: [], free: [], heads: [], cells, columns: [] };
}

describe('scores and the pairs printed with their slots', () => {
  it('keys a pair printed with a slot label as the template keys the slot, and reads the score row', () => {
    const drafts = new Drafts();
    drafts.put({ key: 'saves', value: [{ con: 4 }, { stealth: 2 }], text: 'Con +4', sources: [], origin: 'label', agreed: true, factors: [] });
    const context = fillContext(templateParts(FIVE_E_2014_MONSTER.template), VARIANT, new Map());
    fillScores(context, reading([{ label: 'str', numbers: [16, 3], spans: [] }]), drafts);
    expect(drafts.get('saves')?.value).toEqual([{ constitution: 4 }, { stealth: 2 }]);
    expect(drafts.get('stats')?.value).toEqual([16, null, null, null, null, null]);
  });
});
