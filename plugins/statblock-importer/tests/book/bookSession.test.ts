import { beforeAll, describe, expect, it, vi } from 'vitest';
import { UNREAD } from '../../src/book/bookStatus';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import { SHA } from '../support/jobFixtures';
import { atlasWith, fiveE, tokenLibrary } from '../scanJob/scanFixtures';
import { makeJob, settled } from '../scanJob/scanJobFixtures';

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

const book = [fiveE(1, 'Aboleth'), fiveE(3, 'Goblin')];

describe('a book open in a session', () => {
  it('opened only to read has no extraction, and Extract mode makes one the first time it asks', () => {
    const { job, extractions } = makeJob(book, 8);
    const told: string[] = [];
    job.subscribe(() => told.push(job.getStatus().stage?.kind ?? 'failed'));
    expect([job.extraction, extractions(), job.getStatus()]).toEqual([null, 0, UNREAD]);
    const extraction = job.extract();
    expect([job.extract(), job.extraction, extractions(), told]).toEqual([extraction, extraction, 1, ['unread']]);
    job.dispose();
  });

  it('read or drafted before has its extraction at once, on the Reading or Draft it left', () => {
    const draft = draftOf(makeJob(book, 8).job.pdf, book, { templateId: null, createMode: 'new', folder: 'Deep Dwellers' });
    const { job, extractions } = makeJob(book, 8, { draft });
    expect([extractions(), job.extraction?.store.getState().step, job.getStatus()]).toEqual([1, 'book', { stage: { kind: 'draft', statblocks: 2, withArt: 0, save: 'unsaved' }, pending: 'review' }]);
    job.dispose();
  });

  it('tells of its status as its Reading goes, and only when what it says changes', async () => {
    const { job } = makeJob(book, 4);
    const told: unknown[] = [];
    job.subscribe(() => told.push(job.getStatus()));
    const extraction = job.extract();
    expect(told).toHaveLength(1);
    extraction.start({ kind: 'template', templateId: 'builtin:5e-2024-monster' });
    await settled(extraction, (state) => state.step === 'book');
    expect(told.at(-1)).toEqual({ stage: { kind: 'draft', statblocks: 2, withArt: 0, save: 'unsaved' }, pending: 'review' });
    expect(new Set(told).size).toBe(told.length);
    job.dispose();
  });

  it('keeps its PDF open while it imports, though its Panel rests meanwhile, and lets it rest when asked once the import is done', async () => {
    const tokens = tokenLibrary();
    const { job, document } = makeJob(book, 8, { atlas: atlasWith({ tokens }) });
    const extraction = job.extract();
    extraction.start({ kind: 'template', templateId: 'builtin:5e-2024-monster' });
    await settled(extraction, (state) => state.step === 'book');
    extraction.book.edit({ type: 'chooseCollection', collectionId: 'c1' });
    extraction.book.edit({ type: 'setArt', id: 'statblock-1', art: { kind: 'crop', crop: { page: 1, rect: [300, 80, 400, 180] } } });
    const importing = extraction.book.save();
    job.rest();
    await importing;
    expect([document.rests, extraction.store.getState().saving, tokens.made.length]).toEqual([0, { kind: 'idle' }, 1]);
    job.rest();
    expect(document.rests).toBe(1);
    job.dispose();
    expect(document.closed).toBe(true);
  });

  it('forgotten, takes its reader record and its Draft with it', async () => {
    const draft = draftOf(makeJob(book, 8).job.pdf, book, { templateId: null, createMode: 'new', folder: 'Deep Dwellers' });
    const { job, drafts, readerRecords } = makeJob(book, 8, { draft });
    job.reader.edit({ type: 'toggleBookmark', page: 2 });
    job.extraction?.book.edit({ type: 'toggle', id: 'statblock-1' });
    await job.forget();
    job.dispose();
    expect([await drafts.read(SHA), await readerRecords.read(SHA)]).toEqual([null, null]);
  });
});
