import type { Frame, Rect } from './panelGeometry';
import { placeAfter, type Flight, type PanelRecord, type PlaceEvent } from './panelPlace';
import { fitShaped, reshape, type PanelShape, type Shaping } from './panelShape';

/** The panels over one Atlas view, oldest first, the count that orders them in depth and in the stash, and whether the view's tab is the active one. */
export interface PanelsState {
  readonly panels: readonly PanelRecord[];
  readonly clock: number;
  /** Only while its tab is the active one is a full panel a modal layer. */
  readonly tabActive: boolean;
}

export type PanelAction =
  | { readonly type: 'add'; readonly panel: Omit<PanelRecord, 'z' | 'stashedAt' | 'busy'> }
  /** `flown`: a book's flight moves it to its new place. */
  | { readonly type: 'place'; readonly id: number; readonly event: PlaceEvent; readonly flown?: boolean }
  /** Its book's flight has ended: its frame moves by its own motion again, and its stash card shows. */
  | { readonly type: 'landed'; readonly id: number }
  | { readonly type: 'front'; readonly id: number }
  | { readonly type: 'rect'; readonly id: number; readonly rect: Rect }
  /** `opened`: the height a shaped panel was last left at, for a panel that takes its first shape where it opened. */
  | { readonly type: 'shape'; readonly id: number; readonly shape: PanelShape | null; readonly frame: Frame; readonly opened: number | null }
  | { readonly type: 'meta'; readonly id: number; readonly label?: string; readonly cover?: string | null }
  | { readonly type: 'busy'; readonly id: number; readonly busy: boolean }
  | { readonly type: 'fit'; readonly frame: Frame }
  | { readonly type: 'remove'; readonly id: number }
  | { readonly type: 'tab'; readonly active: boolean };

export const NO_PANELS: PanelsState = { panels: [], clock: 0, tabActive: true };

/** `panel` moved by a flight of `flight`'s kind, or by its own motion where there is none. */
function flownAs(panel: PanelRecord, flight: Flight | null): PanelRecord {
  if (flight) return panel.flight === flight ? panel : { ...panel, flight };
  const { flight: ended, ...plain } = panel;
  return ended ? plain : panel;
}

const shapingOf = (panel: Pick<PanelRecord, 'rect' | 'shaping'>): Shaping => panel.shaping ?? { shape: null, memory: { at: panel.rect, other: null } };

function changeOne(state: PanelsState, id: number, change: (panel: PanelRecord, tick: number) => PanelRecord | null): PanelsState {
  const tick = state.clock + 1;
  let changed = false;
  const panels = state.panels.map((panel) => {
    if (panel.id !== id) return panel;
    const next = change(panel, tick);
    if (!next || next === panel) return panel;
    changed = true;
    return next;
  });
  return changed ? { ...state, panels, clock: tick } : state;
}

/** The layer's panels after `action`; the same state where it changes nothing. */
export function panelsReducer(state: PanelsState, action: PanelAction): PanelsState {
  switch (action.type) {
    case 'add': {
      const tick = state.clock + 1;
      const stashedAt = action.panel.place === 'stashed' ? tick : 0;
      return { ...state, panels: [...state.panels, { ...action.panel, shaping: shapingOf(action.panel), z: tick, stashedAt, busy: false }], clock: tick };
    }
    case 'place':
      return changeOne(state, action.id, (panel, tick) => {
        const next = placeAfter(panel, action.event);
        if (!next) return null;
        // A panel that shows again comes to the front; one that goes into the stash becomes the stash's face.
        if (next.place === 'stashed') return flownAs({ ...panel, ...next, stashedAt: tick }, action.flown ? 'landing' : null);
        if (next.place === 'closing') return { ...panel, ...next };
        return flownAs({ ...panel, ...next, z: tick }, action.flown ? 'flying' : null);
      });
    case 'landed':
      return changeOne(state, action.id, (panel) => flownAs(panel, null));
    case 'front': {
      const top = Math.max(0, ...state.panels.map((panel) => panel.z));
      return changeOne(state, action.id, (panel, tick) => (panel.z === top ? null : { ...panel, z: tick }));
    }
    case 'rect':
      return changeOne(state, action.id, (panel) => ({ ...panel, rect: action.rect }));
    case 'shape':
      return changeOne(state, action.id, (panel) => {
        const next = reshape({ rect: panel.rect, ...shapingOf(panel) }, action.shape, action.frame, action.opened);
        return next && { ...panel, rect: next.rect, shaping: { shape: next.shape, memory: next.memory } };
      });
    case 'meta':
      return changeOne(state, action.id, (panel) => ({
        ...panel,
        ...(action.label !== undefined && { label: action.label }),
        ...(action.cover !== undefined && { cover: action.cover }),
      }));
    case 'busy':
      return changeOne(state, action.id, (panel) => (panel.busy === action.busy ? null : { ...panel, busy: action.busy }));
    case 'fit': {
      let changed = false;
      const panels = state.panels.map((panel) => {
        const rect = fitShaped(panel.rect, panel.shaping?.shape ?? null, action.frame);
        if (rect.x === panel.rect.x && rect.y === panel.rect.y && rect.width === panel.rect.width && rect.height === panel.rect.height) return panel;
        changed = true;
        return { ...panel, rect };
      });
      return changed ? { ...state, panels } : state;
    }
    case 'remove': {
      const panels = state.panels.filter((panel) => panel.id !== action.id);
      return panels.length === state.panels.length ? state : { ...state, panels };
    }
    case 'tab':
      return state.tabActive === action.active ? state : { ...state, tabActive: action.active };
  }
}

/** The one store of a view's panels: the layer dispatches, React reads it with `useSyncExternalStore`. */
export class PanelStore {
  private state: PanelsState = NO_PANELS;
  private readonly listeners = new Set<() => void>();

  readonly getSnapshot = (): PanelsState => this.state;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  get(id: number): PanelRecord | undefined {
    return this.state.panels.find((panel) => panel.id === id);
  }

  /** Applies `action`; true where it changed something, after the listeners heard of it. */
  dispatch(action: PanelAction): boolean {
    const next = panelsReducer(this.state, action);
    if (next === this.state) return false;
    this.state = next;
    for (const listener of [...this.listeners]) listener();
    return true;
  }
}
