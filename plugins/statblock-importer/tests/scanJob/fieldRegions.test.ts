import { describe, expect, it } from 'vitest';
import { draftOf, readStatblocks } from '../../src/scanJob/book/bookDraft';
import { draftFile, parseDraft } from '../../src/scanJob/book/draftParse';
import { boxStatblock, draftReducer } from '../../src/scanJob/book/draftReducer';
import { parseRegions, regionOf, type FieldRegions } from '../../src/scanJob/fieldRegions';
import { keptReadingFile, parseKeptReading, type KeptReading } from '../../src/scanJob/reading/keptReading';
import { bookPdf, fiveE } from './scanFixtures';

const SHA = 'abc';
const REGIONS: FieldRegions = { ac: [[40, 120, 90, 130]], stats: [[40, 160, 290, 190]], 'stats.5': [[210, 176, 290, 190]], actions: [[40, 300, 160, 390], [170, 60, 290, 120]] };
const CHOICE = { templateId: 'builtin:5e-2024-monster', createMode: 'with', folder: 'Deep Dwellers' } as const;
const placed = { ...fiveE(1, 'Aboleth'), regions: REGIONS };

describe('where a statblock\'s values were read', () => {
  it('names a value\'s own place, else the whole value\'s for a part of it, else none', () => {
    expect(regionOf(placed, 'stats.5')).toEqual([[210, 176, 290, 190]]);
    expect(regionOf(placed, 'stats.2')).toEqual([[40, 160, 290, 190]]);
    expect(regionOf(placed, 'actions')).toHaveLength(2);
    expect(regionOf(placed, 'senses')).toBeNull();
    expect(regionOf(fiveE(1, 'Aboleth'), 'ac')).toBeNull();
  });

  it('stays with a statblock into its draft, through the draft\'s file and back to the reading', () => {
    const draft = draftOf(bookPdf(SHA, 'Deep Dwellers.pdf', 9), [placed, fiveE(2, 'Goblin')], CHOICE);
    expect(draft.statblocks.map((statblock) => statblock.regions)).toEqual([REGIONS, undefined]);
    expect(parseDraft(JSON.stringify(draftFile(draft)), SHA)).toEqual(draft);
    expect(readStatblocks(draft)[0]?.regions).toEqual(REGIONS);
  });

  it('stays with a statblock read from a box drawn by hand', () => {
    const draft = draftOf(bookPdf(SHA, 'Deep Dwellers.pdf', 9), [], CHOICE);
    const added = draftReducer(draftReducer(draft, { type: 'box', id: 'added-1', frame: { parts: [{ page: 2, rect: [30, 40, 300, 500] }] } }), { type: 'teach', template: null, statblocks: [boxStatblock('added-1', { page: 2, rect: [30, 40, 300, 500] }, { fields: { name: 'Kraken' }, doubts: [], regions: REGIONS })] });
    expect(added.statblocks[0]?.regions).toEqual(REGIONS);
  });

  it('stays with a kept reading', () => {
    const kept: KeptReading = { version: 1, pdf: bookPdf(SHA, 'Deep Dwellers.pdf', 9), reader: { reader: 'scan', version: 1 }, template: 'builtin:5e-2024-monster', statblocks: [placed], skippedPages: [], progress: { kind: 'complete' } };
    expect(parseKeptReading(JSON.stringify(keptReadingFile(kept)), SHA)).toEqual(kept);
  });

  it('read back from a file leaves out a place that is no rectangle, and refuses nothing for it', () => {
    expect(parseRegions({ ac: [[1, 2, 3, 4]], hp: [[1, 2, 3]], name: 'top', speed: [], cr: [[1, 2, 3, 'x']] })).toEqual({ ac: [[1, 2, 3, 4]] });
    expect(parseRegions([1, 2])).toBeUndefined();
    const draft = draftOf(bookPdf(SHA, 'Deep Dwellers.pdf', 9), [{ ...fiveE(1, 'Aboleth'), regions: { ac: 'top' } as unknown as FieldRegions }], CHOICE);
    expect(parseDraft(JSON.stringify(draftFile(draft)), SHA)?.statblocks[0]).toMatchObject({ id: 'statblock-1' });
    expect(parseDraft(JSON.stringify(draftFile(draft)), SHA)?.statblocks[0]?.regions).toBeUndefined();
  });
});
