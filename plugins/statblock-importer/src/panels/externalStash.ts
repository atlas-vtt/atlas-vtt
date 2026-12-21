import { quietly } from './LayerPanel';
import type { PlaceEvent } from './panelPlace';
import type { PanelStore } from './panelStore';

/** Live metadata update for a mounted stash-only card. */
export type StashCardMeta = (change: { label?: string; cover?: string | null }) => void;

/** A stash-only card placed into `PanelStash` beside stashed book panels (e.g. a pinned book-page preview). */
export interface StashCardSpec {
  readonly label: string;
  readonly cover: string | null;
  readonly onShow: () => void;
  readonly onClose: () => void;
  /** Called when the card is mounted into the store, providing a live metadata updater. */
  readonly onReady?: (setMeta: StashCardMeta) => void;
  /** Called when the layer itself is dismissed (tab closed / plugin unloading), distinct from user `onClose`. */
  readonly onDismiss?: () => void;
}

const ZERO_RECT = { x: 0, y: 0, width: 0, height: 0 } as const;

/**
 * Tracks external stash-only cards on a `PanelLayer`'s store so they share `PanelStash` with regular book panels
 * without mounting a `PanelFrame`, and notifies `onEmpty` whenever removing one may leave the layer empty.
 */
export class ExternalStash {
  private readonly entries = new Map<number, Pick<StashCardSpec, 'onShow' | 'onClose' | 'onDismiss'>>();

  constructor(
    private readonly store: PanelStore,
    private readonly beforeShow: () => void,
    private readonly onEmpty: () => void,
  ) {}

  get size(): number {
    return this.entries.size;
  }

  add(id: number, card: StashCardSpec): () => void {
    this.entries.set(id, { onShow: card.onShow, onClose: card.onClose, ...(card.onDismiss && { onDismiss: card.onDismiss }) });
    this.store.dispatch({
      type: 'add',
      panel: { id, key: `stash:${id}`, label: card.label, cover: card.cover, mode: 'floating', place: 'stashed', rect: ZERO_RECT, stashOnly: true },
    });
    card.onReady?.((change) => {
      if (!this.entries.has(id)) return;
      this.store.dispatch({ type: 'meta', id, ...change });
    });
    return () => {
      if (!this.entries.delete(id)) return;
      this.store.dispatch({ type: 'remove', id });
      this.onEmpty();
    };
  }

  /** Handles a stash card click (`show`) or close (`close`); returns true when `id` belonged to this stash. */
  handle(id: number, event: PlaceEvent): boolean {
    const entry = this.entries.get(id);
    if (!entry) return false;
    if (event !== 'show' && event !== 'close') return true;
    this.entries.delete(id);
    this.store.dispatch({ type: 'remove', id });
    if (event === 'show') {
      this.beforeShow();
      quietly(entry.onShow, 'stashCard.onShow');
    } else {
      quietly(entry.onClose, 'stashCard.onClose');
    }
    this.onEmpty();
    return true;
  }

  clear(): void {
    const previous = [...this.entries.entries()];
    this.entries.clear();
    for (const [id, entry] of previous) {
      this.store.dispatch({ type: 'remove', id });
      if (entry.onDismiss) quietly(entry.onDismiss, 'stashCard.onDismiss');
    }
  }
}
