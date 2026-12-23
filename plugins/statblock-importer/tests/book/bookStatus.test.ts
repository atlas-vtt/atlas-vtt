import { describe, expect, it } from 'vitest';
import { bookStatus, readingShare, type StatusSource } from '../../src/book/bookStatus';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import { bookPdf, fiveE } from '../scanJob/scanFixtures';

const found = [fiveE(1, 'Aboleth'), fiveE(3, 'Goblin')];
const draft = draftOf(bookPdf('a'.repeat(64), 'Deep Dwellers.pdf', 8), found, { templateId: null, createMode: 'new', folder: 'Deep Dwellers' });

function state(more: Partial<StatusSource>): StatusSource {
  return { step: 'reading', phase: { kind: 'idle' }, statblocks: [], draft: null, ...more };
}

describe('a book\'s status', () => {
  it('names how far the book came and what waits for the user, from never searched to imported', () => {
    const cases: readonly [string, StatusSource][] = [
      ['never searched', state({})],
      ['reading', state({ phase: { kind: 'reading', page: 6, total: 10 }, statblocks: found })],
      ['about to read on', state({ statblocks: found })],
      ['stopped', state({ phase: { kind: 'stopped', page: 3, total: 9 }, statblocks: found })],
      ['failed', state({ phase: { kind: 'failed', message: 'x' } })],
      ['found nothing', state({ phase: { kind: 'read' } })],
      ['read, its book about to open', state({ phase: { kind: 'read' }, statblocks: found })],
      ['in review', state({ step: 'book', phase: { kind: 'read' }, statblocks: found, draft })],
      ['imported', state({ step: 'saved', phase: { kind: 'read' }, statblocks: found, draft })],
    ];
    expect(cases.map(([name, source]) => [name, bookStatus(source)])).toEqual([
      ['never searched', { stage: { kind: 'unread' }, pending: null }],
      ['reading', { stage: { kind: 'reading', share: 0.5, found: 2 }, pending: 'reading' }],
      ['about to read on', { stage: { kind: 'reading', share: 0, found: 2 }, pending: 'reading' }],
      ['stopped', { stage: { kind: 'stopped', share: 2 / 9, found: 2 }, pending: 'reading' }],
      ['failed', { stage: null, pending: 'reading' }],
      ['found nothing', { stage: { kind: 'read', found: 0 }, pending: null }],
      ['read, its book about to open', { stage: { kind: 'read', found: 2 }, pending: 'review' }],
      ['in review', { stage: { kind: 'draft', statblocks: 2, withArt: 0, save: 'unsaved' }, pending: 'review' }],
      ['imported', { stage: { kind: 'draft', statblocks: 2, withArt: 0, save: 'unsaved' }, pending: null }],
    ]);
  });

  it('is the same object for the same state, and says how much was read for the resume pill', () => {
    const reading = state({ phase: { kind: 'reading', page: 6, total: 10 } });
    expect(bookStatus(reading)).toBe(bookStatus(reading));
    expect([bookStatus(reading), bookStatus(state({ phase: { kind: 'read' } })), bookStatus(state({}))].map(({ stage }) => readingShare(stage))).toEqual([0.5, 1, 0]);
  });
});
