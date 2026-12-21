import type { OverlayHost } from '../atlas/atlasViews';
import type { PanelsState, PanelStore } from './panelStore';

/**
 * A full panel covers the view, whichever tab or pane has focus: Tab from a sidebar would otherwise reach the map's
 * controls under it. Atlas takes the map's keys only from the active tab's inert view, so another tab loses nothing.
 */
function coversView({ panels }: PanelsState): boolean {
  return panels.some((panel) => panel.place === 'full');
}

/**
 * Has Atlas keep its view under the layer inert while a full panel shows over it, so neither Tab nor a press reaches the
 * map behind. What it returns stops following and lets the view go.
 */
export function followHostModal(store: Pick<PanelStore, 'getSnapshot' | 'subscribe'>, host: Pick<OverlayHost, 'setModal'>): () => void {
  let modal = false;
  const follow = (): void => {
    const next = coversView(store.getSnapshot());
    if (next === modal) return;
    modal = next;
    host.setModal(next);
  };
  const unsubscribe = store.subscribe(follow);
  follow();
  return () => {
    unsubscribe();
    if (modal) host.setModal(false);
    modal = false;
  };
}
