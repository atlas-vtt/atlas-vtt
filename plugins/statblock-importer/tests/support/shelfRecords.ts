import type { Highlight } from '../../src/read/readerTypes';
import type { ShelfRecords } from '../../src/shelf/shelfTypes';

/** The books' reader records for a shelf in a test: their highlights by book, which it counts the reads of and writes to. */
export interface RecordsStandIn {
  readonly records: ShelfRecords;
  /** The books whose record was read, in order. */
  readonly reads: string[];
  /** The book's record written with `highlights`, as a reader writes it. */
  readonly write: (sha256: string, highlights: readonly Highlight[]) => void;
}

export function recordsStandIn(kept: ReadonlyMap<string, readonly Highlight[]> = new Map()): RecordsStandIn {
  const disk = new Map(kept);
  const reads: string[] = [];
  const listeners = new Set<(sha256: string, highlights: readonly Highlight[]) => void>();
  return {
    reads,
    records: {
      highlights: (sha256) => {
        reads.push(sha256);
        return Promise.resolve(disk.get(sha256) ?? []);
      },
      onWritten: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
    write: (sha256, highlights) => {
      disk.set(sha256, highlights);
      for (const listener of listeners) listener(sha256, highlights);
    },
  };
}

/** A highlight with `note` on `page`, a line down the page at `top`. */
export function notedHighlight(id: string, page: number, note: string, { text = 'Open the gate', name, top = 100 }: { text?: string; name?: string; top?: number } = {}): Highlight {
  return { id, page, rects: [[54, top, 200, top + 12]], text, ...(name ? { name } : {}), note, color: 'yellow', createdAt: 1 };
}
