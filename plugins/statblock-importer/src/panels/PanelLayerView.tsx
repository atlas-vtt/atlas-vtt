import React, { useSyncExternalStore } from 'react';
import { AnimatePresence } from 'framer-motion';
import type { Frame, Rect } from './panelGeometry';
import { isModal, type PanelRecord, type PlaceEvent } from './panelPlace';
import type { PanelStore } from './panelStore';
import { PanelFrame } from './PanelFrame';
import { PanelStash } from './PanelStash';

/** What the layer's drawing asks of the layer. */
export interface PanelActions {
  frame(): Frame;
  /** The ref of panel `id`'s host, the same function on every render. */
  hostRef(id: number): (element: HTMLDivElement | null) => void;
  place(id: number, event: PlaceEvent): void;
  front(id: number): void;
  /** A finished move or resize, once the pointer is let go. */
  rect(id: number, rect: Rect): void;
  /** Panel `id`'s exit motion has ended. */
  finished(id: number): void;
  /** The stash's column of cards opened. */
  stashOpened(): void;
  /** What moves panel `id`'s page into a window of its own; `null` where it can have none. */
  popOut(id: number): (() => void) | null;
}

interface PanelLayerViewProps {
  readonly store: PanelStore;
  readonly actions: PanelActions;
}

/** The depths panels and the stash stand at over the view. */
interface LayerDepths {
  readonly panels: ReadonlyMap<number, number>;
  readonly stash: number;
}

/**
 * The panel last opened, shown or pressed stands in front, whatever its mode. The stash stands right under the front
 * full panel, which covers the view, and over every panel where none is full. Depths go by rank, so the numbers stay small.
 */
export function layerDepths(panels: readonly PanelRecord[]): LayerDepths {
  const shown = panels.filter((panel) => panel.place !== 'stashed').sort((a, b) => a.z - b.z);
  const depths = new Map(shown.map((panel, index) => [panel.id, 2 * (index + 1)]));
  const full = shown.reduce((top, panel) => (panel.place === 'full' ? depths.get(panel.id) ?? top : top), 0);
  return { panels: depths, stash: full > 0 ? full - 1 : 2 * shown.length + 1 };
}

/** Every panel of a view, in the order they were opened so none is ever remounted, and the stash of those put away. */
export function PanelLayerView({ store, actions }: PanelLayerViewProps): React.JSX.Element {
  const { panels, tabActive } = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const depths = layerDepths(panels);
  const stashed = panels.filter((panel) => panel.place === 'stashed').sort((a, b) => b.stashedAt - a.stashedAt);
  return (
    <div className="asi-panels">
      {panels.filter((panel) => !panel.stashOnly).map((panel) => (
        <PanelFrame key={panel.id} panel={panel} depth={depths.panels.get(panel.id) ?? 0} modal={isModal(panel, panels, tabActive)} actions={actions} />
      ))}
      {/* A stash whose last book flies out goes at once: the book is the flight's now. */}
      <AnimatePresence custom={panels.some((panel) => panel.flight === 'flying')}>
        {stashed.length > 0 && <PanelStash key="stash" cards={stashed} depth={depths.stash} actions={actions} />}
      </AnimatePresence>
    </div>
  );
}
