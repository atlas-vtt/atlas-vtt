import { describe, expect, it } from 'vitest';
import { bookStatus, readingShare, type StatusSource } from '../../src/book/bookStatus';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import { bookPdf, fiveE } from '../scanJob/scanFixtures';

const found = [fiveE(1, 'Aboleth'), fiveE(3, 'Goblin')];
const draft = draftOf(bookPdf('a'.repeat(64), 'Deep Dwellers.pdf', 8), found, { templateId: null, createMode: 'new', folder: 'Deep Dwellers' });

function state(more: Partial<StatusSource>): StatusSource {
  return { step: 'reading', phase: { kind: 'idle' }, draft: null, ...more };
}

describe('a book\'s status', () => {
  it('names how far the book came and what waits for the user, from never opened for its statblocks to imported', () => {
    const cases: readonly [string, StatusSource][] = [
      ['not opened', state({})],
      ['reading', state({ phase: { kind: 'reading', page: 6, total: 10 } })],
      ['stopped', state({ phase: { kind: 'stopped', page: 3, total: 9 } })],
      ['failed', state({ phase: { kind: 'failed', message: 'x' } })],
      ['open with no statblock drawn', state({ phase: { kind: 'read' } })],
      ['in review', state({ step: 'book', phase: { kind: 'read' }, draft })],
      ['imported', state({ step: 'saved', phase: { kind: 'read' }, draft })],
    ];
    expect(cases.map(([name, source]) => [name, bookStatus(source)])).toEqual([
      ['not opened', { stage: { kind: 'unread' }, pending: null }],
      ['reading', { stage: { kind: 'reading', share: 0.5 }, pending: 'reading' }],
      ['stopped', { stage: { kind: 'stopped', share: 2 / 9 }, pending: 'reading' }],
      ['failed', { stage: null, pending: 'reading' }],
      ['open with no statblock drawn', { stage: { kind: 'read' }, pending: null }],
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
