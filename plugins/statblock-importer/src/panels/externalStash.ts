import { quietly } from './LayerPanel';
import type { Rect } from './panelGeometry';
import type { PlaceEvent } from './panelPlace';
import type { PanelStore } from './panelStore';

/** Live metadata update for a mounted stash-only card. */
export type StashCardMeta = (change: { label?: string; cover?: string | null }) => void;

/** A stash-only card placed into `PanelStash` beside stashed book panels (e.g. a pinned book-page preview). */
export interface StashCardSpec {
  readonly label: string;
  readonly cover: string | null;
  /** Where the preview stands on screen (window pixels) as it enters the stash, so it flies into its card like a book. */
  readonly from?: Rect;
  /** Outer corner radius of the preview in CSS pixels. */
  readonly corner?: number;
  /** Where the preview will stand on screen (window pixels) when restored out of the stash. */
  readonly target?: () => Rect | null;
  readonly onShow: () => void;
  readonly onClose: () => void;
  /** Called when the card is mounted into the store, providing a live metadata updater. */
  readonly onReady?: (setMeta: StashCardMeta) => void;
  /** Called when the layer itself is dismissed (tab closed / plugin unloading), distinct from user `onClose`. */
  readonly onDismiss?: () => void;
}

/** Flight hooks used by `ExternalStash` so stashed page previews share `BookFlights` motion with books. */
export interface ExternalCardFlights {
  know(cover: string | null): void;
  flies(cover: string | null): boolean;
  flyIn(id: number, cover: string | null, from: Rect, corner: number | null, onLanded: () => void): boolean;
  prepareOut(id: number, cover: string | null, to: Rect, corner: number | null, onReveal: () => void, onDone: () => void): (() => void) | null;
  landed(id: number): void;
  drop(id: number): void;
  flush(fn: () => void): void;
}

/** Builds an `ExternalCardFlights` adapter over a layer's `BookFlights` instance. */
export function cardFlightsOf(
  flights: Pick<ExternalCardFlights, 'know' | 'flies' | 'drop'> & {
    flyCardIn: ExternalCardFlights['flyIn'];
    prepareCardOut: ExternalCardFlights['prepareOut'];
  },
  landed: (id: number) => void,
  flush: (fn: () => void) => void,
): ExternalCardFlights {
  return {
    know: (cover) => flights.know(cover),
    flies: (cover) => flights.flies(cover),
    flyIn: (id, cover, from, corner, onLanded) => flights.flyCardIn(id, cover, from, corner, onLanded),
    prepareOut: (id, cover, to, corner, onReveal, onDone) => flights.prepareCardOut(id, cover, to, corner, onReveal, onDone),
    landed,
    drop: (id) => flights.drop(id),
    flush,
  };
}

interface StoredCard {
  cover: string | null;
  readonly corner: number | null;
  readonly target: (() => Rect | null) | undefined;
  readonly onShow: () => void;
  readonly onClose: () => void;
  readonly onDismiss: (() => void) | undefined;
}

const ZERO_RECT = { x: 0, y: 0, width: 0, height: 0 } as const;

/**
 * Tracks external stash-only cards on a `PanelLayer`'s store so they share `PanelStash` (and `BookFlights`) with
 * regular book panels without mounting a `PanelFrame`, notifying `onEmpty` whenever removing one may leave the layer empty.
 */
export class ExternalStash {
  private readonly entries = new Map<number, StoredCard>();
  private readonly flyingOut = new Set<number>();

  constructor(
    private readonly store: PanelStore,
    private readonly beforeShow: () => void,
    private readonly onEmpty: () => void,
    private readonly flights?: ExternalCardFlights,
  ) {}

  get size(): number {
    return this.entries.size + this.flyingOut.size;
  }

  add(id: number, card: StashCardSpec): () => void {
    const stored: StoredCard = {
      cover: card.cover,
      corner: card.corner ?? null,
      target: card.target,
      onShow: card.onShow,
      onClose: card.onClose,
      onDismiss: card.onDismiss,
    };
    this.entries.set(id, stored);
    this.flights?.know(card.cover);
    const canFly = Boolean(card.from && this.flights?.flies(card.cover));
    const dispatchAdd = (): void => {
      this.store.dispatch({
        type: 'add',
        panel: { id, key: `stash:${id}`, label: card.label, cover: card.cover, mode: 'floating', place: 'stashed', rect: ZERO_RECT, stashOnly: true, ...(canFly && { flight: 'landing' as const }) },
      });
    };
    if (canFly && this.flights && card.from) {
      this.flights.flush(dispatchAdd);
      if (!this.flights.flyIn(id, card.cover, card.from, stored.corner, () => this.flights?.landed(id))) this.flights.landed(id);
    } else {
      dispatchAdd();
    }
    card.onReady?.((change) => {
      if (!this.entries.has(id)) return;
      if (change.cover !== undefined) {
        stored.cover = change.cover;
        this.flights?.know(change.cover);
      }
      this.store.dispatch({ type: 'meta', id, ...change });
    });
    return () => {
      const removed = this.entries.delete(id) || this.flyingOut.delete(id);
      if (!removed) return;
      this.flights?.drop(id);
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
    if (event === 'close') {
      this.flights?.drop(id);
      this.store.dispatch({ type: 'remove', id });
      quietly(entry.onClose, 'stashCard.onClose');
      this.onEmpty();
      return true;
    }
    const dest = entry.target?.() ?? null;
    this.beforeShow();
    const start = dest && this.flights
      ? this.flights.prepareOut(
        id,
        entry.cover,
        dest,
        entry.corner,
        () => quietly(entry.onShow, 'stashCard.onShow'),
        () => {
          if (!this.flyingOut.delete(id)) return;
          this.store.dispatch({ type: 'remove', id });
          this.onEmpty();
        },
      )
      : null;
    if (start && this.flights) {
      this.flyingOut.add(id);
      this.flights.flush(() => this.store.dispatch({ type: 'place', id, event: 'show', flown: true }));
      start();
      return true;
    }
    this.flights?.drop(id);
    this.store.dispatch({ type: 'remove', id });
    quietly(entry.onShow, 'stashCard.onShow');
    this.onEmpty();
    return true;
  }

  clear(): void {
    const previous = [...this.entries.entries()];
    const flying = [...this.flyingOut];
    this.entries.clear();
    this.flyingOut.clear();
    for (const id of flying) {
      this.flights?.drop(id);
      this.store.dispatch({ type: 'remove', id });
    }
    for (const [id, entry] of previous) {
      this.flights?.drop(id);
      this.store.dispatch({ type: 'remove', id });
      if (entry.onDismiss) quietly(entry.onDismiss, 'stashCard.onDismiss');
    }
  }
}
