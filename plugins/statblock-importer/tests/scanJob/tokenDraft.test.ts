import { beforeAll, describe, expect, it, vi } from 'vitest';
import { draftPdfOf } from '../../src/book/pdfRecord';
import { bookStatus } from '../../src/book/bookStatus';
import { draftOf, type BookDraft } from '../../src/scanJob/book/bookDraft';
import { SHA } from '../support/jobFixtures';
import { fiveE } from './scanFixtures';
import { makeExtraction, scanInfo, settled } from './scanJobFixtures';

const FIVE_E = 'builtin:5e-2024-monster';
const PDF = draftPdfOf(scanInfo(8), 'Deep Dwellers.pdf', { kind: 'vault', path: 'Books/Deep Dwellers.pdf' });
const FOUND = [fiveE(1, 'Aboleth'), fiveE(3, 'Goblin')];

/** The draft of a book a build that extracts no statblocks made tokens of: one drawn and imported, one only drawn. */
const TOKENS: BookDraft = {
  ...draftOf(PDF, [], { templateId: null, createMode: 'new', folder: 'My dwellers' }),
  collectionId: 'c1',
  tokens: [
    { id: 't1', name: 'Eel', crop: { page: 2, rect: [10, 10, 60, 60] } },
    { id: 't2', name: 'Crab', crop: { page: 4, rect: [20, 20, 90, 90] } },
  ],
  library: [{ of: { kind: 'token', id: 't1' }, tokenId: 'token-eel', imagePath: 'atlas-vtt/assets/eel.webp', made: { art: '2|10,10,60,60', name: 'Eel', statblockPath: null, ring: '0.5000,0.5000,0.3703' }, tagged: true }],
  imported: { 'token:t1': { at: 5, asked: 'as-imported' } },
};

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

describe('a book only tokens were made of before', () => {
  it('waits to be read as a book never read does, its tokens kept', () => {
    const { extraction, log } = makeExtraction(FOUND, 8, { draft: TOKENS });
    const state = extraction.store.getState();
    expect([state.step, state.phase.kind, log.reads]).toEqual(['reading', 'idle', 0]);
    expect(state.draft?.tokens).toEqual(TOKENS.tokens);
  });

  it('is read once asked, and holds the statblocks found beside its tokens, in its file as well', async () => {
    const { extraction, drafts } = makeExtraction(FOUND, 8, { draft: TOKENS });
    const stages = new Set<string | undefined>();
    extraction.store.subscribe((state) => stages.add(bookStatus(state).stage?.kind));
    extraction.goOn();
    const { draft } = await settled(extraction, (state) => state.step === 'book');
    expect(draft?.statblocks.map(({ fields }) => fields.name)).toEqual(['Aboleth', 'Goblin']);
    expect(draft).toMatchObject({ templateId: FIVE_E, createMode: 'extended', folder: 'My dwellers', collectionId: 'c1', tokens: TOKENS.tokens, library: TOKENS.library });
    expect(stages).toContain('reading');
    extraction.book.edit({ type: 'toggle', id: 'statblock-1' });
    await extraction.book.flush();
    const written = await drafts.read(SHA);
    expect([written?.statblocks.length, written?.tokens.length, written?.library.length]).toEqual([2, 2, 1]);
  });

  it('opens on its draft without a second reading once it was read', async () => {
    const first = makeExtraction(FOUND, 8, { draft: TOKENS });
    first.extraction.goOn();
    await settled(first.extraction, (state) => state.step === 'book');
    await first.extraction.dispose();
    const draft = await first.drafts.read(SHA);
    const kept = await first.readings.read(SHA);
    if (!draft) throw new Error('The draft was not kept.');
    const { extraction, log } = makeExtraction(FOUND, 8, { draft, kept });
    extraction.goOn();
    expect([extraction.store.getState().step, extraction.store.getState().draft?.statblocks.length, log.reads]).toEqual(['book', 2, 0]);
  });

  it('takes the statblocks of a reading that ended before its draft was written', async () => {
    const first = makeExtraction(FOUND, 8);
    first.extraction.goOn();
    await settled(first.extraction, (state) => state.step === 'book');
    await first.extraction.dispose();
    const { extraction, log } = makeExtraction(FOUND, 8, { draft: TOKENS, kept: await first.readings.read(SHA) });
    const { draft } = await settled(extraction, (state) => state.step === 'book');
    expect([draft?.statblocks.length, draft?.tokens.length, log.reads]).toEqual([2, 2, 0]);
  });

  it('stays open where a reading found nothing in it', async () => {
    const first = makeExtraction([], 8);
    first.extraction.goOn();
    await settled(first.extraction, (state) => state.phase.kind === 'read');
    await first.extraction.dispose();
    const { extraction } = makeExtraction([], 8, { draft: TOKENS, kept: await first.readings.read(SHA) });
    expect(extraction.store.getState().step).toBe('book');
  });

  it('goes back to where it can be read from the screen of an import, and to its statblocks once it was', async () => {
    const { extraction } = makeExtraction(FOUND, 8, { draft: TOKENS });
    extraction.book.reopen();
    expect(extraction.store.getState().step).toBe('reading');
    extraction.goOn();
    await settled(extraction, (state) => state.step === 'book');
    extraction.book.reopen();
    expect(extraction.store.getState().step).toBe('book');
  });
});
