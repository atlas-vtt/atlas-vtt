// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { draftPdfOf } from '../../src/book/pdfRecord';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import { atlasWith, tokenLibrary } from '../scanJob/scanFixtures';
import { makeExtraction, scanInfo } from '../scanJob/scanJobFixtures';

/** In a build that extracts statblocks a book has a draft of tokens alone until it is read: there is no template then, and no note to write. */

it('imports the tokens of a book not read for its statblocks yet, and goes on at its reading', async () => {
  const library = tokenLibrary();
  const pdf = draftPdfOf(scanInfo(4), 'Deep Dwellers.pdf', { kind: 'vault', path: 'Books/Deep Dwellers.pdf' });
  const draft = {
    ...draftOf(pdf, [], { templateId: null, createMode: 'new' as const, folder: 'Deep Dwellers' }), collectionId: 'c1',
    tokens: [{ id: 'token-1', name: 'Wight', crop: { page: 0, rect: [60, 60, 200, 200] as const } }],
  };
  const { extraction, vault } = makeExtraction([], 4, { draft, atlas: atlasWith({ tokens: library }) });
  await extraction.book.save();
  const { step, saving, summary } = extraction.store.getState();
  expect([library.made.map(({ name }) => name), step, saving.kind, summary?.library?.tokens, [...vault.files.keys()]]).toEqual([['Wight'], 'saved', 'idle', 1, []]);
  extraction.book.reopen();
  expect(extraction.store.getState().step).toBe('reading');
});
