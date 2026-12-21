import { useCallback, useMemo, useState } from 'react';
import { useStore } from 'zustand';
import { chainOf, parentKeys, type Keyed } from '../../read/outlineFolds';
import type { Searchable } from '../../read/sideSearch';
import { useBookSession } from '../panel/PanelContext';

const NONE: readonly string[] = [];

export interface ContentsFolds {
  /** The keys of the entries with entries under them. */
  readonly parents: ReadonlySet<string>;
  /** The keys of the entries above the one the reader is at, outermost first. */
  readonly chain: readonly string[];
  readonly isOpen: (key: string) => boolean;
  readonly setOpen: (key: string, open: boolean) => void;
}

/**
 * Which of the contents' entries stand open (`outlineFolds.ts`): those opened by hand, kept in the book's reader record
 * under `scope` (the list they were opened in), and `current`, the entry the reader is at, with those above it. One of
 * these closed by hand stays closed while the reader stays in it, and opens again once the reader comes back to it.
 */
export function useContentsFolds<T extends Keyed>(entries: readonly Searchable<T>[], current: string | null, scope: string): ContentsFolds {
  const job = useBookSession();
  const kept = useStore(job.reader.store, (record) => record.contentsOpen ?? NONE);
  const opened = useMemo(() => new Set(kept), [kept]);
  const parents = useMemo(() => parentKeys(entries), [entries]);
  const chain = useMemo(() => chainOf(entries, current), [entries, current]);
  // The entries that hold the reader's place: those above the current one, and the current one itself.
  const reach = useMemo(() => (current === null ? chain : [...chain, current]), [chain, current]);
  const reachKey = reach.join('\n');
  const [shut, setShut] = useState<{ readonly reach: string; readonly keys: readonly string[] }>({ reach: reachKey, keys: NONE });
  if (shut.reach !== reachKey) setShut({ reach: reachKey, keys: shut.keys.filter((key) => reach.includes(key)) });
  const isOpen = useCallback((key: string): boolean => opened.has(scope + key) || (reach.includes(key) && !shut.keys.includes(key)), [opened, scope, reach, shut]);
  const setOpen = useCallback((key: string, open: boolean): void => {
    job.reader.edit({ type: 'contentsOpen', key: scope + key, open });
    setShut((was) => {
      const keys = was.keys.filter((each) => each !== key);
      return { reach: was.reach, keys: !open && reach.includes(key) ? [...keys, key] : keys };
    });
  }, [job, scope, reach]);
  return { parents, chain, isOpen, setOpen };
}
