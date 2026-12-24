import { describe, expect, it } from 'vitest';
import type { StoreApi } from 'zustand/vanilla';
import { followEmptyReadings } from '../../src/plugin/emptyReadings';
import type { BookSession } from '../../src/book/BookSession';
import type { BookSessions } from '../../src/book/BookSessions';
import type { ExtractionState } from '../../src/extract/extractionState';
import { fiveE } from '../scanJob/scanFixtures';
import { sessionStandIn } from '../support/sessionStandIn';

function session(): { readonly sessions: Pick<BookSessions, 'subscribe' | 'all'>; readonly add: (fileName: string) => StoreApi<ExtractionState> } {
  const jobs: BookSession[] = [];
  const listeners = new Set<() => void>();
  return {
    sessions: {
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      all: () => jobs,
    },
    add: (fileName) => {
      const { session, state } = sessionStandIn({ fileName });
      jobs.push(session);
      for (const listener of listeners) listener();
      return state;
    },
  };
}

describe('a reading that ends with no statblock', () => {
  it('is told once, and a reading that found statblocks, one stopped or a book opened read is not', () => {
    const { sessions, add } = session();
    const told: string[] = [];
    const stop = followEmptyReadings(sessions, (fileName) => told.push(fileName));
    const empty = add('Bare Rules.pdf');
    const full = add('Deep Dwellers.pdf');
    const stopped = add('Sky Lords.pdf');
    add('Opened Read.pdf').setState({ phase: { kind: 'read' } });

    empty.setState({ phase: { kind: 'reading', page: 1, total: 8 } });
    full.setState({ phase: { kind: 'reading', page: 1, total: 8 } });
    stopped.setState({ phase: { kind: 'reading', page: 1, total: 8 } });
    empty.setState({ phase: { kind: 'read' } });
    full.setState({ statblocks: [fiveE(1, 'Aboleth')] });
    full.setState({ phase: { kind: 'read' } });
    stopped.setState({ phase: { kind: 'stopped', page: 3, total: 8 } });
    empty.setState({ step: 'reading' });
    expect(told).toEqual(['Bare Rules.pdf']);

    stop();
    empty.setState({ phase: { kind: 'reading', page: 1, total: 8 } });
    empty.setState({ phase: { kind: 'read' } });
    expect(told).toEqual(['Bare Rules.pdf']);
  });
});
