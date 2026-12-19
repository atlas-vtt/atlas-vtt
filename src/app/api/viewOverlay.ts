import type { App, View, WorkspaceLeaf } from 'obsidian';
import { ATLAS_VIEW_TYPE } from '../atlasViewType';
import { DASHBOARD_VIEW_TYPE } from '../dashboard-view';
import { getActiveWorkspaceLeaf } from '../utils/embeddedLeafFocus';
import { OVERLAY_HOST_CLASS } from '../keyboard/mapHotkeys';
import type { Remove, ViewOverlayHost } from './apiTypes';
import { followCorner } from './overlayCorner';
import { stillRunning, type Running } from './apiRunning';

/** The views a host lies over: a map and the start page. */
const ATLAS_VIEWS: ReadonlySet<string> = new Set([ATLAS_VIEW_TYPE, DASHBOARD_VIEW_TYPE]);

const isAtlasLeaf = (leaf: WorkspaceLeaf | null): leaf is WorkspaceLeaf => leaf !== null && ATLAS_VIEWS.has(leaf.view.getViewType());

/** Opens Atlas's start page in a tab of its own; null where it could not. */
export type OpenStartPage = () => Promise<WorkspaceLeaf | null>;

/**
 * The Atlas tab brought to the front and made active: the active tab where it is Atlas's (the one the asset manager
 * stood over), else Atlas's map, else a start page; a start page is opened where Atlas has no tab open.
 */
async function revealAtlasLeaf(app: App, openStartPage: OpenStartPage, running: Running): Promise<WorkspaceLeaf | null> {
  const { workspace } = app;
  const active = getActiveWorkspaceLeaf(workspace);
  const leaf = isAtlasLeaf(active) ? active : workspace.getLeavesOfType(ATLAS_VIEW_TYPE)[0] ?? workspace.getLeavesOfType(DASHBOARD_VIEW_TYPE)[0] ?? await stillRunning(running, openStartPage());
  if (!leaf) return null;
  await stillRunning(running, leaf.loadIfDeferred());
  await stillRunning(running, workspace.revealLeaf(leaf));
  workspace.setActiveLeaf(leaf, { focus: true });
  return isAtlasLeaf(leaf) ? leaf : null;
}

interface Host {
  readonly el: HTMLElement;
  readonly gone: Set<() => void>;
  readonly stopCorner: () => void;
}

const hosts = new Map<View, Host>();

/**
 * The view's host, made once: in the leaf's element beside the view's, never in the view's root. A leaf isolates and
 * contains what it holds, so Atlas's dialogs and Obsidian's menus stand above it, React (which owns the start page's
 * root) owns none of it, and the map's pointer handlers on the view's element never see an event inside it. The view's
 * element makes no stacking context of its own, so the host's layer stands between the map and the map's UI layer.
 */
function hostOf(view: View): Host {
  const known = hosts.get(view);
  if (known) return known;
  const parent = view.containerEl.parentElement ?? view.containerEl;
  const el = parent.createDiv({ cls: `atlas-vtt-plugin ${OVERLAY_HOST_CLASS}` });
  const host: Host = { el, gone: new Set(), stopCorner: followCorner(view.containerEl, el) };
  hosts.set(view, host);
  view.register(() => drop(view));
  return host;
}

function drop(view: View): void {
  const host = hosts.get(view);
  if (!host) return;
  hosts.delete(view);
  host.stopCorner();
  setModal(view, false);
  host.el.remove();
  for (const listener of [...host.gone]) {
    try {
      listener();
    } catch (error) {
      console.error('[Atlas] A view overlay\'s onGone failed:', error);
    }
  }
}

/**
 * Under a modal layer the view is inert, as under one of Atlas's own dialogs: nothing in it takes focus or presses, and
 * the host stands above all of it, Atlas's interface included (`$z-atlas-view-overlay-modal`).
 */
function setModal(view: View, modal: boolean): void {
  view.containerEl.toggleAttribute('inert', modal);
  hosts.get(view)?.el.toggleAttribute('data-atlas-modal', modal);
}

/** `views.overlayHost`: the host over the Atlas tab brought to the front; null where no Atlas tab could open. */
export async function overlayHost(app: App, openStartPage: OpenStartPage, running: Running): Promise<ViewOverlayHost | null> {
  const leaf = await revealAtlasLeaf(app, openStartPage, running);
  if (!leaf) return null;
  const { view } = leaf;
  const host = hostOf(view);
  return Object.freeze({
    el: host.el,
    onGone: (listener: () => void): Remove => {
      if (typeof listener !== 'function' || hosts.get(view) !== host) return () => undefined;
      const once = (): void => { Reflect.apply(listener, undefined, []); };
      host.gone.add(once);
      return () => { host.gone.delete(once); };
    },
    setModal: (modal: boolean): void => {
      if (hosts.get(view) === host) setModal(view, modal === true);
    },
  });
}

/** Atlas unloads: every host leaves its view, telling its listeners. */
export function releaseOverlayHosts(): void {
  for (const view of [...hosts.keys()]) drop(view);
}
