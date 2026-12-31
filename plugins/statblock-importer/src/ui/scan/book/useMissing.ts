import { useCallback, useEffect, useReducer } from 'react';
import type { ItemKind } from '../../../scanJob/book/importList';
import { missingOf, type Missing } from '../../../scanJob/book/missingParts';
import { useAtlas, usePanel } from '../../panel/PanelContext';
import { useDraft } from './BookContext';

/** Files come and go many at a time: what shows them is drawn once for a run of them. */
const SETTLE_MS = 100;

/** Tells what the user does not have of an imported item (`missingOf`), as the vault is now; drawn again as files come and go. */
export function useMissing(): (kind: ItemKind, id: string) => Missing | null {
  const { app } = usePanel();
  const draft = useDraft();
  const library = Boolean(useAtlas()?.tokens);
  const [turn, changed] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    let timer: number | null = null;
    const tell = (): void => {
      timer ??= window.setTimeout(() => {
        timer = null;
        changed();
      }, SETTLE_MS);
    };
    const refs = [app.vault.on('create', tell), app.vault.on('delete', tell)];
    return () => {
      refs.forEach((ref) => app.vault.offref(ref));
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [app]);
  // Another `turn` is another answer, for the rows that keep theirs.
  return useCallback((kind, id) => missingOf(draft, kind, id, { holds: (path) => app.vault.getAbstractFileByPath(path) !== null, library }), [app, draft, library, turn]);
}
