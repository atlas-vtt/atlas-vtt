import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { ExtractionState } from '../../extract/extractionState';
import type { AtlasAssetManager } from '../../atlas/atlasViews';
import { useAtlas } from '../panel/PanelContext';
import { useExtractionState } from '../scan/useExtraction';
import { madeOfInitials } from '../../scanJob/book/bookPlan';

/** The way to the tokens an import made or changed in Atlas's library. */
export interface TokensInAtlas {
  /** It opens Atlas's token editor on them, else the asset manager's Tokens tab, with them selected and in view. */
  readonly edits: boolean;
  readonly open: () => void;
}

const NONE: readonly string[] = [];

/** The tokens the last import made or changed, by Atlas's ids. */
function useImported(): { readonly all: readonly string[]; readonly withArt: readonly string[] } {
  const last = useExtractionState((state) => state.lastImport);
  const library = useExtractionState((state) => state.draft?.library);
  return useMemo(() => {
    const all = last ? [...new Set([...last.made, ...last.changed.keys()])] : NONE;
    const initials = new Set(library?.flatMap(({ tokenId, made }) => (madeOfInitials(made) ? [tokenId] : [])));
    return { all, withArt: all.filter((id) => !initials.has(id)) };
  }, [last, library]);
}

/** Opens Atlas's token editor on `ids`, once at a time. */
function useEditor(manager: AtlasAssetManager | null): ((ids: readonly string[]) => void) | null {
  const editTokens = manager?.editTokens;
  const open = useRef(false);
  const edit = useCallback((ids: readonly string[]): void => {
    if (!editTokens || open.current) return;
    open.current = true;
    editTokens(ids).catch((error: unknown) => console.error('[Atlas Books] Atlas\'s token editor could not be opened', error)).finally(() => {
      open.current = false;
    });
  }, [editTokens]);
  return editTokens ? edit : null;
}

/** `null` where the last import made no token in Atlas's library, or Atlas shows none. Tokens of initials alone have no art to edit. */
export function useShowTokens(): TokensInAtlas | null {
  const manager = useAtlas()?.assetManager ?? null;
  const made = useExtractionState((state) => (state.summary?.library?.tokens ?? 0) > 0);
  const { all, withArt } = useImported();
  const edit = useEditor(manager);
  return useMemo(() => {
    if (!manager || !made) return null;
    return edit && withArt.length > 0 ? { edits: true, open: () => edit(withArt) } : { edits: false, open: () => manager.openTokens(all) };
  }, [manager, made, all, withArt, edit]);
}

const isSaved = (state: ExtractionState): boolean => state.step === 'saved';

/** As an import ends, Atlas's token editor opens on what it made: ring, background and name are chosen there. */
export function useEditAfterImport(): void {
  const saved = useExtractionState(isSaved);
  const tokens = useShowTokens();
  const before = useRef(saved);
  useEffect(() => {
    const ended = saved && !before.current;
    before.current = saved;
    if (ended && tokens?.edits) tokens.open();
  }, [saved, tokens]);
}
