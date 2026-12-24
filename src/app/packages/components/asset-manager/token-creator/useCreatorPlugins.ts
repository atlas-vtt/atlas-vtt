import { useEffect, useMemo, useRef } from 'react';
import type { App } from 'obsidian';
import { cardEdit, cardsGone, type CardHost } from '../../../../api/apiCardEdits';
import { editsStopped, tokenEditorEntries } from '../../../../api/apiTokenEditor';
import type { CreatorRingHost } from '../../../../ringPanel/PreviewRing';
import type { RingPanelEntry } from '../../../../ringPanel/ringPanelModel';
import { keepHeld, releaseHeld } from '../../../../ringPanel/heldPictures';
import { picturesOfLooks } from '../../../../tokenLooks/lookPictures';
import { creatorRequests } from './creatorRequests';
import type { CreatorMode, EditTokenInput, TokenPreview } from './types';
import type { TokenPreviewsApi } from './useTokenPreviews';

interface CreatorPluginsOptions {
  app: App;
  mode: CreatorMode;
  previews: TokenPreviewsApi;
  editToken: EditTokenInput | null;
  /** Registers a tag in the creator's collection. */
  createTag: (name: string) => Promise<string>;
  /** Open for new tokens: takes the cards plugins ask for (`tokenEditor.create`). */
  takesCards: boolean;
  /** Shows the collection plugins' cards go to. */
  onCollection: (id: string) => void;
  /** Chooses an edited token's picture again (`CreatorRingHost.chooseArt`). */
  chooseArt?: (() => void) | undefined;
}

/**
 * What plugins reach of an open creator: their entries in its ring panels, each handing them the cards it is open for
 * (`cardEdit`), and the cards they ask it to open with. The edits end with their cards or the creator; the pictures
 * they put on cards stay in memory while a card or the creator's draft holds them.
 */
export function useCreatorPlugins({ app, mode, previews, editToken, createTag, takesCards, onCollection, chooseArt }: CreatorPluginsOptions): CreatorRingHost {
  const latest = useRef(previews);
  latest.current = previews;
  const tag = useRef(createTag);
  tag.current = createTag;
  const edited = useRef(editToken);
  edited.current = editToken;
  const stop = useRef(new AbortController());

  const host = useMemo<CardHost>(() => ({
    app,
    get editToken() { return edited.current; },
    // The cards as they are now: a plugin's `set` changes a card and replaces its art before the creator renders again.
    card: (id) => latest.current.current().find((preview) => preview.id === id),
    update: (id, patch) => latest.current.update(id, patch),
    replaceArt: (id, file) => {
      const card = latest.current.current().find((preview) => preview.id === id);
      if (!card) return;
      const { name, tags, showRing, size, look, statblockPath, vaultPath } = card;
      latest.current.addImages([{ file, id, name, look, ...(tags && { tags }), ...(showRing !== undefined && { showRing }), size, ...(statblockPath && { statblockPath }), ...(vaultPath && { vaultPath }) }]);
    },
    createTag: (name) => tag.current(name),
  }), [app]);

  const ids = previews.previews.map((preview) => preview.id).join('\n');
  useEffect(() => { cardsGone(host, new Set(ids ? ids.split('\n') : [])); }, [host, ids]);

  useEffect(() => {
    const controller = new AbortController();
    stop.current = controller;
    const stopHolding = keepHeld(() => picturesOfLooks(latest.current.current()));
    return () => {
      controller.abort();
      cardsGone(host, new Set());
      stopHolding();
      // After the previews' own cleanup has kept the draft, which holds its cards' pictures on.
      window.setTimeout(releaseHeld, 0);
    };
  }, [host, mode]);

  useEffect(() => {
    if (!takesCards) return undefined;
    const take = (): void => {
      for (const request of creatorRequests.list()) {
        if (!creatorRequests.remove(request)) continue;
        onCollection(request.collectionId);
        latest.current.addImages([...request.images]);
        request.taken();
      }
    };
    take();
    return creatorRequests.subscribe(take);
  }, [takesCards, onCollection]);

  return useMemo<CreatorRingHost>(() => ({
    chooseArt,
    entriesFor: (cards: readonly TokenPreview[]): readonly RingPanelEntry[] => tokenEditorEntries.list().map((entry, index) => ({
      id: `plugin-${index}`,
      title: entry.title,
      icon: entry.icon,
      open: () => {
        const signal = AbortSignal.any([stop.current.signal, editsStopped()]);
        const edits = Object.freeze(cards.map((card) => cardEdit(host, card.id, signal)));
        try {
          entry.open(edits);
        } catch (error) {
          console.error(`[AtlasApi] The token editor entry "${entry.title}" of another plugin failed:`, error);
        }
      },
    })),
  }), [chooseArt, host]);
}
