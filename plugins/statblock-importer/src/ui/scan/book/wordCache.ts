import { useEffect, useState } from 'react';
import type { LayerLine } from '../../../scan/scanTypes';
import { pageWords, type PageWord } from './pointWords';

/** The words of a book's pages as its text layer holds them, read from the worker once per page while the book is open. */
export class WordCache {
  private readonly pages = new Map<number, Promise<readonly PageWord[]>>();

  constructor(private readonly layer: (page: number) => Promise<readonly LayerLine[]>) {}

  /** A page the worker could not read has no words, and is asked for again next time. */
  of(page: number): Promise<readonly PageWord[]> {
    const known = this.pages.get(page);
    if (known) return known;
    const read = this.layer(page).then(pageWords, (error: unknown) => {
      console.error(`[Atlas Statblock Importer] The words of page ${page + 1} could not be read`, error);
      this.pages.delete(page);
      return [];
    });
    this.pages.set(page, read);
    return read;
  }
}

/** The words of `page` while `active`; `null` until they are read. */
export function usePageWords(cache: WordCache, page: number, active: boolean): readonly PageWord[] | null {
  const [words, setWords] = useState<{ readonly page: number; readonly words: readonly PageWord[] } | null>(null);
  useEffect(() => {
    if (!active) return undefined;
    let live = true;
    void cache.of(page).then((read) => {
      if (live) setWords({ page, words: read });
    });
    return () => {
      live = false;
    };
  }, [cache, page, active]);
  return active && words?.page === page ? words.words : null;
}
