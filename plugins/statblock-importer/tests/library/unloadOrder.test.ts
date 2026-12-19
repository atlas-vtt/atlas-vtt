import { beforeAll, expect, it, vi } from 'vitest';
import { draftPdfOf } from '../../src/book/pdfRecord';
import { BookSessions } from '../../src/book/BookSessions';
import { BookLibrary } from '../../src/library/BookLibrary';
import { Covers } from '../../src/library/covers';
import type { WorkerClients } from '../../src/plugin/WorkerClients';
import type { KeptReading } from '../../src/scanJob/reading/keptReading';
import { BookStore } from '../../src/store/bookStore';
import { draftProgress } from '../../src/store/bookEntry';
import type { PdfWorkerClient } from '../../src/worker/PdfWorkerClient';
import { fiveE, memoryAdapter, memoryApp } from '../scanJob/scanFixtures';
import { atlasSource, fakeClient, fakeReader, fakeTextReader, memoryLastSystem, PLUGIN_DIR, scanInfo, settled, TEXTS } from '../scanJob/scanJobFixtures';
import { pdfVault } from './librarySupport';

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

const BOOK = [fiveE(1, 'Aboleth'), fiveE(3, 'Goblin')];
const PDF = draftPdfOf(scanInfo(8), 'Deep Dwellers.pdf', { kind: 'vault', path: 'Books/Deep Dwellers.pdf' });
const READ: KeptReading = { version: 1, pdf: PDF, reader: { reader: 'scan', version: 1 }, template: 'builtin:5e-2024-monster', statblocks: BOOK, skippedPages: [], progress: { kind: 'complete' } };

it('writes the last edit of a book open at the unload into its draft and into the book\'s entry, which agree once it is through', async () => {
  const disk = memoryAdapter();
  const books = new BookStore(disk, PLUGIN_DIR);
  await books.readings.write(READ);
  const workers = { create: (): PdfWorkerClient => fakeClient(scanInfo(8)).client, release: () => undefined } as unknown as WorkerClients;
  const sessions = new BookSessions({ app: memoryApp().app, workers, readers: () => ({ scan: fakeReader(BOOK), text: fakeTextReader([]) }), books, atlas: atlasSource(), stampOf: () => null, unopened: () => undefined, ...TEXTS, lastSystem: memoryLastSystem() });
  const library = new BookLibrary({ books, covers: new Covers(books.covers), sessions, vault: () => pdfVault({}), coverOf: async (_sha, data) => data });
  const job = await sessions.probe('Deep Dwellers.pdf', { kind: 'vault', path: 'Books/Deep Dwellers.pdf' }, () => Promise.resolve(new ArrayBuffer(4)));
  const extraction = job?.extraction;
  if (!extraction) throw new Error('The book did not open for its statblocks.');
  await settled(extraction, (state) => state.step === 'book');
  await extraction.book.flush();
  extraction.book.edit({ type: 'setArt', id: 'statblock-1', art: { kind: 'vault', path: 'Art/Aboleth.png' } });
  await library.dispose(sessions.dispose());
  const draft = await new BookStore(disk, PLUGIN_DIR).drafts.read(PDF.sha256);
  const entries = JSON.parse(disk.files.get(`${PLUGIN_DIR}/books.json`) ?? '{}') as { books: { progress: unknown }[] };
  expect(draft?.statblocks[0]?.art).toEqual({ kind: 'vault', path: 'Art/Aboleth.png' });
  expect(entries.books.map((entry) => entry.progress)).toEqual([draft && draftProgress(draft)]);
});
