import type { BookSession } from '../book/BookSession';
import type { BookSessions } from '../book/BookSessions';

/**
 * Calls `tell` with a book's file name once its reading in this session ends with no statblock: the book stays on
 * Atlas's Books tab, and without a word the user would take one that vanished from view for one still read.
 * What it returns stops following the jobs.
 */
export function followEmptyReadings(sessions: Pick<BookSessions, 'subscribe' | 'all'>, tell: (fileName: string) => void): () => void {
  const followed = new Map<BookSession, () => void>();
  const follow = (): void => {
    const jobs = new Set(sessions.all());
    for (const [job, off] of followed) {
      if (jobs.has(job)) continue;
      off();
      followed.delete(job);
    }
    for (const job of jobs) {
      if (followed.has(job)) continue;
      let before = job.getStatus().stage;
      followed.set(job, job.subscribe(() => {
        const { stage } = job.getStatus();
        // A book read by its own print opens for the user to box its statblocks: that is no end to tell of.
        if (stage?.kind === 'read' && stage.found === 0 && before?.kind === 'reading' && !job.extraction?.store.getState().schema) tell(job.fileName);
        before = stage;
      }));
    }
  };
  const off = sessions.subscribe(follow);
  follow();
  return () => {
    off();
    for (const each of followed.values()) each();
    followed.clear();
  };
}
