import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { TextStatblockReader } from '../../src/scanJob/reading/statblockReader';
import type { ReadStatblock } from '../../src/scanJob/scanJobTypes';
import type { BookTeaching } from '../../src/teach/bookTeaching';
import { fiveE } from './scanFixtures';
import { drawnOn, makeExtraction, PLUGIN_DIR, settled } from './scanJobFixtures';

// The draft's autosave and the teacher time their writes on the window.
beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

/** The step's reading of a scanned book through its recognised pages: the statblocks the scan reader read with other values, and one more. */
function throughRecognition(heard: BookTeaching[]): TextStatblockReader['teach'] {
  return (_pages, teaching) => {
    heard.push(teaching);
    const read: ReadStatblock[] = [{ ...fiveE(1, 'Aboleth', { ac: 3 }), id: 't-1' }, { ...fiveE(3, 'Goblin', { ac: 3 }), id: 't-3' }, { ...fiveE(6, 'Kraken'), id: 't-6' }];
    const statblocks = read.map((statblock) => {
      const of = teaching.boxes.find(({ parts: [part] }) => part?.page === statblock.page)?.id;
      return of === undefined ? statblock : { ...statblock, of };
    });
    return Promise.resolve({ learning: { candidates: [], next: null, settled: false }, fixes: [], values: { check: null, toCheck: 0, unsure: [] }, read: { template: 'builtin:5e-2024-monster', statblocks }, skipped: [] });
  };
}

describe('a scanned book read by the scan reader', () => {
  const book = [fiveE(1, 'Aboleth'), fiveE(3, 'Goblin')];

  it('has its pages recognised once it is read and laid out for teaching, and is taught through them, keeping what the scan reader read', async () => {
    const heard: BookTeaching[] = [];
    const { extraction, disk } = makeExtraction(book, 8, { recognise: throughRecognition(heard) });
    expect(extraction.teaches).toBe(false);
    extraction.goOn();
    await settled(extraction, (state) => state.recognition.kind === 'done' && state.draft !== null);
    expect([extraction.teaches, extraction.teachesOverScan]).toEqual([true, true]);
    expect([...disk.files.keys()].filter((path) => path.startsWith(`${PLUGIN_DIR}/recognition/`))).toHaveLength(1);
    // The user draws the goblin, which the scan reader read too, and a kraken it did not read.
    await drawnOn(extraction, [fiveE(3, 'Goblin'), fiveE(6, 'Kraken')]);
    const taught = await settled(extraction, (state) => state.draft?.statblocks[1]?.fields.name !== undefined);
    expect(taught.draft?.statblocks.map((statblock) => [statblock.fields.name, statblock.fields.ac])).toEqual([['Goblin', 17], ['Kraken', 17]]);
    // The book was laid out once every page was recognised, with nothing taught, before the boxes were drawn.
    expect(heard.map((teaching) => teaching.boxes.length)).toEqual([0, 2]);
  });
});
