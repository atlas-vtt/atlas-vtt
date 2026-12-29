import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { TextStatblockReader } from '../../src/scanJob/reading/statblockReader';
import type { ReadStatblock } from '../../src/scanJob/scanJobTypes';
import type { BookTeaching } from '../../src/teach/bookTeaching';
import { fiveE } from './scanFixtures';
import { LateAnswers } from '../support/lateAnswers';
import { makeExtraction, PLUGIN_DIR, settled } from './scanJobFixtures';

// The draft's autosave and the teacher time their writes on the window.
beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

const FIVE_E = { kind: 'template', templateId: 'builtin:5e-2024-monster' } as const;

/** The step's reading of a scanned book through its recognised pages: the statblocks the scan reader read with other values, and one more. */
function throughRecognition(heard: BookTeaching[]): TextStatblockReader['teach'] {
  return (_pages, teaching) => {
    heard.push(teaching);
    const statblocks: ReadStatblock[] = [{ ...fiveE(1, 'Aboleth', { ac: 3 }), id: 't-1' }, { ...fiveE(3, 'Goblin', { ac: 3 }), id: 't-3' }, { ...fiveE(6, 'Kraken'), id: 't-6' }];
    return Promise.resolve({ learning: { candidates: [], next: null, settled: false }, fixes: [], values: { check: null, toCheck: 0, unsure: [] }, read: { template: 'builtin:5e-2024-monster', statblocks }, skipped: [] });
  };
}

describe('a scanned book read by the scan reader', () => {
  const book = [fiveE(1, 'Aboleth'), fiveE(3, 'Goblin')];

  it('has its pages recognised once it is read and laid out for teaching, and is taught through them, keeping what the scan reader read', async () => {
    const heard: BookTeaching[] = [];
    const { extraction, disk } = makeExtraction(book, 8, { recognise: throughRecognition(heard) });
    expect(extraction.teaches).toBe(false);
    extraction.start(FIVE_E);
    await settled(extraction, (state) => state.recognition.kind === 'done' && state.draft !== null);
    expect([extraction.teaches, extraction.teachesOverScan]).toEqual([true, true]);
    expect([...disk.files.keys()].filter((path) => path.startsWith(`${PLUGIN_DIR}/recognition/`))).toHaveLength(1);
    extraction.frames.box({ page: 6, rect: [36, 72, 300, 400] });
    const taught = await settled(extraction, (state) => state.draft?.statblocks[2]?.fields.name !== undefined);
    expect(taught.draft?.statblocks.map((statblock) => [statblock.fields.name, statblock.fields.ac])).toEqual([['Aboleth', 17], ['Goblin', 17], ['Kraken', 17]]);
    // The book was laid out once every page was recognised, with nothing taught, before the box was drawn.
    expect(heard.map((teaching) => teaching.boxes.length)).toEqual([0, 1]);
  });
});

describe('a value fixed on a recognised book, which the step reaches no statblock of', () => {
  const FRAME = { parts: [{ page: 1, rect: fiveE(1, 'Aboleth').rect }] };

  /** The book read and recognised, its worker's answers under the test's hand; `fail` makes each step fail. */
  async function recognised(): Promise<{ readonly extraction: ReturnType<typeof makeExtraction>['extraction']; readonly worker: LateAnswers; readonly armour: () => unknown; readonly fix: () => void; readonly rest: () => Promise<void>; readonly step: { fails: boolean } }> {
    const worker = new LateAnswers();
    const step = { fails: false };
    const reads = throughRecognition([]);
    const { extraction } = makeExtraction([fiveE(1, 'Aboleth'), fiveE(3, 'Goblin')], 8, {
      recognise: async (pages, teaching, signal, into) => {
        await worker.give(() => { if (step.fails) throw new Error('The worker is gone.'); });
        const reply = await reads(pages, teaching, signal, into);
        return { ...reply, fixes: (teaching.fixes ?? []).map((_, at) => ({ fix: at, reach: 'none' as const, contradicts: [] })) };
      },
    });
    extraction.start(FIVE_E);
    await settled(extraction, (state) => state.recognition.kind === 'done' && state.draft !== null);
    const { id } = extraction.store.getState().draft?.statblocks[0] ?? { id: '' };
    return {
      extraction, worker, step,
      armour: () => extraction.store.getState().draft?.statblocks[0]?.fields.ac,
      fix: () => void extraction.teacher?.fix({ statblock: FRAME, key: 'ac', value: { kind: 'typed', text: '20' } }, { id, key: 'ac', value: 20 }),
      rest: () => vi.waitFor(() => { if (extraction.teacher?.busy) throw new Error('The book is still read again.'); }),
    };
  }

  it('is set all the same, and stays when a tick set before the step ended is taken back', async () => {
    const { extraction, worker, armour, fix, rest } = await recognised();
    const release = worker.hold();
    fix();
    extraction.book.edit({ type: 'toggle', id: extraction.store.getState().draft?.statblocks[1]?.id ?? '' });
    release();
    await rest();
    expect(armour()).toBe(20);
    extraction.history.undo();
    await rest();
    expect([extraction.store.getState().draft?.statblocks[1]?.included, armour()]).toEqual([false, 20]);
    extraction.history.undo();
    await rest();
    expect(armour()).toBe(17);
  });

  it('is not set once it was taken back, though the step fails, and is when it is made again', async () => {
    const { extraction, armour, worker, fix, rest, step } = await recognised();
    const release = worker.hold();
    fix();
    extraction.history.undo();
    step.fails = true;
    release();
    await rest();
    expect([extraction.store.getState().teach.state.phase.kind, armour()]).toEqual(['failed', 17]);
    step.fails = false;
    extraction.history.redo();
    await rest();
    expect(armour()).toBe(20);
  });
});
