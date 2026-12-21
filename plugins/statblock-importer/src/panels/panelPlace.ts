import type { Rect } from './panelGeometry';
import type { Shaping } from './panelShape';

/** How a panel shows over the Atlas view: floating over the map, or over the whole view. */
export type PanelMode = 'floating' | 'full';

/** Where a panel is: shown in its mode, or put away in the stash. */
export type PanelPlace = PanelMode | 'stashed';

/** Where a panel of the layer is: one of its places, or leaving with its exit motion (then it is gone). */
export type LayerPlace = PanelPlace | 'closing';

/** One book's panel over an Atlas view, as the layer's store holds it. */
export interface PanelRecord {
  readonly id: number;
  /** One panel per key. */
  readonly key: string;
  readonly label: string;
  /** The address of the picture on its stash card; `null`: the card shows a book. */
  readonly cover: string | null;
  /** The mode it shows in, and comes back in from the stash. */
  readonly mode: PanelMode;
  readonly place: LayerPlace;
  /** Where it stands while floating, in the layer's pixels. */
  readonly rect: Rect;
  /** The shape its floating box keeps for its page (`reshape`); the layer gives it none as it opens. */
  readonly shaping?: Shaping;
  /** Its order among the panels: the higher, the further in front. */
  readonly z: number;
  /** When it went into the stash, by the layer's count: the newest stashed lies in front of the stash's heap. */
  readonly stashedAt: number;
  /** Its page holds it (`PanelHandle.hold`): the user can neither close, stash, switch nor move it. */
  readonly busy: boolean;
  /**
   * Its book's flight (`flight/`) moves it: `flying` while its frame comes or goes with the flight, `landing` while its
   * stash card also waits, hidden, for the flight to land on it. Absent, its frame moves by its own motion.
   */
  readonly flight?: Flight;
  /** Stash-only card (e.g. a pinned book-page preview): shown only inside `PanelStash`, never as a `PanelFrame`. */
  readonly stashOnly?: boolean;
}

/** How a book's flight moves a panel (`PanelRecord.flight`). */
export type Flight = 'flying' | 'landing';

/** What the user, or the page through its handle, asks of a panel's place; a mode switches the panel into it. */
export type PlaceEvent = 'stash' | 'show' | 'toggleMode' | 'close' | PanelMode;

/**
 * The one way a panel's place changes. Floating and full switch into each other; either goes into the stash; a
 * stashed panel comes back in the mode it had, which a mode asked for while stashed changes; any panel starts to
 * close, and a closing one changes no more. Null where the event changes nothing.
 */
export function placeAfter(record: Pick<PanelRecord, 'mode' | 'place'>, event: PlaceEvent): { mode: PanelMode; place: LayerPlace } | null {
  const { mode, place } = record;
  if (place === 'closing') return null;
  switch (event) {
    case 'close':
      return { mode, place: 'closing' };
    case 'stash':
      return place === 'stashed' ? null : { mode, place: 'stashed' };
    case 'show':
      return place === 'stashed' ? { mode, place: mode } : null;
    case 'toggleMode': {
      if (place === 'stashed') return null;
      const next: PanelMode = mode === 'floating' ? 'full' : 'floating';
      return { mode: next, place: next };
    }
    case 'floating':
    case 'full':
      if (mode === event) return null;
      return { mode: event, place: place === 'stashed' ? place : event };
  }
}

/** Whether a panel is a modal layer: shown over the whole view, in front of every other panel shown, while its tab is the active one. */
export function isModal(record: Pick<PanelRecord, 'id' | 'place'>, panels: readonly PanelRecord[], tabActive: boolean): boolean {
  if (record.place !== 'full' || !tabActive) return false;
  return frontOf(panels.filter(isShowing))?.id === record.id;
}

/** The one of `panels` furthest in front, if any. */
export function frontOf(panels: readonly PanelRecord[]): PanelRecord | null {
  return panels.reduce<PanelRecord | null>((top, panel) => (!top || panel.z > top.z ? panel : top), null);
}

/** Whether a panel stands over the view now: neither stashed, stash-only nor leaving. */
export function isShowing(record: Pick<PanelRecord, 'place' | 'stashOnly'>): boolean {
  return !record.stashOnly && (record.place === 'floating' || record.place === 'full');
}
