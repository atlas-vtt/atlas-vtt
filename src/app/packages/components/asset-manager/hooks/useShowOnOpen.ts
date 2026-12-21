import { useEffect, useRef } from 'react';
import type { AssetManagerShow } from '../../../../api/apiTypes';
import type { AssetService } from '../../../../services/AssetService';
import type { RevealMoved } from './useRevealMoved';

/**
 * What a plugin asked the manager to show as it opens (`assetManager.open`), over the place it was left at: `search` in
 * its search field, and the assets `ids` names in the collection that holds the first of them, selected and scrolled
 * to as a move's "Open collection" shows its cards, with no search or tag hiding them. Ids it does not know are left out.
 */
export function useShowOnOpen(isOpen: boolean, show: AssetManagerShow | undefined, assets: AssetService | null, reveal: RevealMoved, setSearch: (search: string) => void, setTagIds: (ids: string[]) => void): void {
  // The reveal of the render the lookup ends in: its collection is the one shown then.
  const latest = useRef(reveal);
  latest.current = reveal;
  const shown = useRef(false);
  // Once per opening, as soon as the asset service is there, which comes after the window's first render.
  useEffect(() => {
    if (!isOpen) shown.current = false;
    if (!isOpen || !show || !assets || shown.current) return;
    shown.current = true;
    const { ids = [], search } = show;
    if (search !== undefined || ids.length > 0) setSearch(search ?? '');
    let current = true;
    void Promise.all(ids.map((id) => assets.getAssetById(id))).then((found) => {
      const first = found.find((asset) => asset !== null);
      if (!current || !first) return;
      setTagIds([]);
      latest.current.inCollection(first.collection, found.flatMap((asset) => (asset?.collection === first.collection ? [asset.id] : [])));
    });
    return () => { current = false; };
  }, [isOpen, assets]);
}
