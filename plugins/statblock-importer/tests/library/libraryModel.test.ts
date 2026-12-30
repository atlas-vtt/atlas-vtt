import { everythingIn } from '../scanJob/bookSaveSupport';
import { describe, expect, it } from 'vitest';
import { libraryBooks, titleOf, type BookPdf, type LiveBook } from '../../src/library/libraryModel';
import type { DraftPdf } from '../../src/book/pdfRecord';
import { draftOf, type BookDraft } from '../../src/scanJob/book/bookDraft';
import { draftReducer, type DraftAction } from '../../src/scanJob/book/draftReducer';
import { draftProgress, type BookEntry, type BookProgress } from '../../src/store/bookEntry';
import { bookPdf, fiveE } from '../scanJob/scanFixtures';

const A = 'a'.repeat(64);
const B = 'b'.repeat(64);
const C = 'c'.repeat(64);

function pdfOf(sha256: string, fileName: string, more: Partial<DraftPdf> = {}): DraftPdf {
  return bookPdf(sha256, fileName, 8, { vaultPath: `Books/${fileName}`, firstPage: { width: 600, height: 800 }, ...more });
}

function draft(sha256: string, fileName: string, ...actions: DraftAction[]): BookDraft {
  const made = draftOf(pdfOf(sha256, fileName), [fiveE(1, 'Aboleth'), fiveE(3, 'Goblin'), fiveE(5, 'Ogre')], { templateId: null, createMode: 'new', folder: 'Bestiary' });
  return actions.reduce(draftReducer, made);
}

function entry(pdf: DraftPdf, progress: BookProgress, workedAt: number, collectionId: string | null = null): BookEntry {
  return { pdf, collectionId, addedAt: 0, workedAt, progress };
}

function entries(...listed: BookEntry[]): Map<string, BookEntry> {
  return new Map(listed.map((each) => [each.pdf.sha256, each]));
}

function live(sha256: string, more: Partial<LiveBook> = {}): LiveBook {
  return { sha256, sessionId: `scan-${sha256.slice(0, 4)}`, fileName: 'New book.pdf', vaultPath: null, stage: { kind: 'reading', share: 0.5, found: 2 }, firstPage: { width: 500, height: 700 }, changedAt: 50, ...more };
}

const NONE = new Set<string>();

describe('the library', () => {
  it('lists every book with an entry, the latest worked on first, with its counts, save state, collection and cover', () => {
    const written = draft(A, 'Deep Dwellers.pdf', { type: 'setArt', id: 'statblock-1', art: { kind: 'vault', path: 'Art/Aboleth.png' } }, { type: 'recordSaved', saved: [{ of: { kind: 'note', id: 'statblock-1' }, path: 'Bestiary/Aboleth.md', written: 'w', made: 'm' }], library: [] });
    const saved = draftReducer(written, { type: 'imported', from: { ...written, statblocks: written.statblocks.slice(0, 1) }, finished: everythingIn({ ...written, statblocks: written.statblocks.slice(0, 1) }), at: 1 });
    const fresh = draft(B, 'Sky Islands.pdf');
    const places = new Map<string, BookPdf>([[A, { kind: 'vault', path: 'Books/Deep Dwellers.pdf' }], [B, { kind: 'missing' }]]);
    const books = libraryBooks({ entries: entries(entry(saved.pdf, draftProgress(saved), 10, 'Underdark'), entry(fresh.pdf, draftProgress(fresh), 20)), live: [], places, covers: new Set([A]) });
    expect(books.map((book) => [book.title, book.stage, book.pdf.kind, book.collectionId, book.cover, book.aspect])).toEqual([
      ['Sky Islands', { kind: 'draft', statblocks: 3, withArt: 0, save: 'unsaved' }, 'missing', null, false, 0.75],
      ['Deep Dwellers', { kind: 'draft', statblocks: 3, withArt: 1, save: 'saved' }, 'vault', 'Underdark', true, 0.75],
    ]);
    const changed = draftReducer(saved, { type: 'setField', id: 'statblock-1', key: 'hp', value: 3 });
    expect(libraryBooks({ entries: entries(entry(changed.pdf, draftProgress(changed), 10)), live: [], places, covers: NONE })[0]?.stage).toMatchObject({ save: 'changed' });
  });

  it('takes a book\'s title from where its entry says its PDF lies, its PDF to lie there until looked for, and one never in the vault as looked for', () => {
    const unread: BookProgress = { kind: 'unread' };
    const books = libraryBooks({ entries: entries(entry(pdfOf(A, 'Deep Dwellers.pdf'), unread, 1)), live: [], places: new Map(), covers: NONE });
    expect([books[0]?.title, books[0]?.pdf]).toEqual(['Deep Dwellers', { kind: 'vault', path: 'Books/Deep Dwellers.pdf' }]);
    const outside = libraryBooks({ entries: entries(entry(pdfOf(A, 'Deep Dwellers.pdf', { vaultPath: null }), unread, 1)), live: [], places: new Map(), covers: NONE });
    expect([outside[0]?.title, outside[0]?.pdf]).toEqual(['Deep Dwellers', { kind: 'looking' }]);
    const moved = libraryBooks({ entries: entries(entry(pdfOf(A, 'Deep Dwellers.pdf', { vaultPath: 'Shelf/The Deep.PDF' }), unread, 1)), live: [], places: new Map([[A, { kind: 'missing' }]]), covers: NONE });
    expect([moved[0]?.title, moved[0]?.pdf]).toEqual(['The Deep', { kind: 'missing' }]);
  });

  it('shows a book read in this session with how far its reading is, and a job\'s draft over its entry, in the entry\'s collection', () => {
    const onDisk = draft(A, 'Deep Dwellers.pdf');
    const newer = draftReducer(onDisk, { type: 'setArt', id: 'statblock-3', art: { kind: 'vault', path: 'Art/Goblin.png' } });
    const books = libraryBooks({
      entries: entries(entry(onDisk.pdf, draftProgress(onDisk), 10, 'Underdark')),
      live: [live(C), live(A, { fileName: 'Deep Dwellers.pdf', vaultPath: 'Books/Deep Dwellers.pdf', stage: draftProgress(newer), changedAt: 5 })],
      places: new Map(),
      covers: NONE,
    });
    expect(books.map((book) => [book.sha256, book.stage, book.sessionId, book.pdf, book.collectionId, book.changedAt])).toEqual([
      [C, { kind: 'reading', share: 0.5, found: 2 }, 'scan-cccc', { kind: 'session' }, null, 50],
      [A, { kind: 'draft', statblocks: 3, withArt: 1, save: 'unsaved' }, 'scan-aaaa', { kind: 'vault', path: 'Books/Deep Dwellers.pdf' }, 'Underdark', 10],
    ]);
    expect(books[0]?.aspect).toBeCloseTo(500 / 700);
  });

  it('leaves out a job whose reading failed, and shows a read one waiting for its template, one that found nothing too', () => {
    const kept = draft(A, 'Deep Dwellers.pdf');
    const books = libraryBooks({
      entries: entries(entry(kept.pdf, draftProgress(kept), 1)),
      live: [live(A, { stage: null }), live(B, { stage: { kind: 'read', found: 0 } }), live(C, { stage: { kind: 'read', found: 4 } })],
      places: new Map(),
      covers: NONE,
    });
    expect(books.map((book) => [book.sha256, book.stage, book.sessionId])).toEqual([
      [B, { kind: 'read', found: 0 }, 'scan-bbbb'],
      [C, { kind: 'read', found: 4 }, 'scan-cccc'],
      [A, { kind: 'draft', statblocks: 3, withArt: 0, save: 'unsaved' }, null],
    ]);
  });

  it('lists a book read, one whose reading found nothing, one whose reading stopped, and one only opened to read', () => {
    const books = libraryBooks({
      entries: entries(
        entry(pdfOf(A, 'Deep Dwellers.pdf'), { kind: 'read', found: 3 }, 30),
        entry(pdfOf(B, 'Sky Islands.pdf'), { kind: 'stopped', share: 0.25, found: 2 }, 20),
        entry(pdfOf(C, 'Empty.pdf'), { kind: 'read', found: 0 }, 10),
        entry(pdfOf('d'.repeat(64), 'Opened.pdf'), { kind: 'unread' }, 5),
      ),
      live: [],
      places: new Map([[A, { kind: 'vault', path: 'Books/Deep Dwellers.pdf' }]]),
      covers: new Set([A]),
    });
    expect(books.map((book) => [book.title, book.stage, book.pdf.kind, book.cover, book.sessionId])).toEqual([
      ['Deep Dwellers', { kind: 'read', found: 3 }, 'vault', true, null],
      ['Sky Islands', { kind: 'stopped', share: 0.25, found: 2 }, 'vault', false, null],
      ['Empty', { kind: 'read', found: 0 }, 'vault', false, null],
      ['Opened', { kind: 'unread' }, 'vault', false, null],
    ]);
  });
});

describe('a book\'s title', () => {
  it('is its PDF\'s file name without the extension and the blanks around it, and never blank', () => {
    expect(titleOf(' Deep Dwellers .pdf', null)).toBe('Deep Dwellers');
    expect(titleOf('upload.pdf', 'Books/Sky Lords.PDF')).toBe('Sky Lords');
    expect(titleOf('   .pdf', null).trim()).not.toBe('');
  });
});
