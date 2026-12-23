import { useEffect, useRef } from 'react';
import type { Remove } from '../../../../api/apiTypes';
import { useBookProvider } from './useBookCards';

/**
 * The provider's search of the books' text (`BookProvider.search`) in `host` while `query` is not empty: asked again
 * in the same box as the query or the collection changes, and taken away only as the box, the provider or the query
 * goes, so the results it shows stay while the next are looked up.
 */
export function useBookTextSearch(host: HTMLElement | null, query: string, collectionId: string): void {
  const provider = useBookProvider();
  const remove = useRef<Remove | null>(null);
  const searching = host !== null && provider?.search !== undefined && query !== '';
  useEffect(() => (searching ? () => {
    remove.current?.();
    remove.current = null;
  } : undefined), [searching, host, provider]);
  useEffect(() => {
    if (host && query !== '' && provider?.search) remove.current = provider.search(query, collectionId, host);
  }, [host, provider, query, collectionId]);
}
