/**
 * Atlas's asset manager, which the importer opens on Atlas's Books tab and closes before a panel shows, and the layer
 * Atlas lays over one of its views for plugins' panels (API 0.3). Read by shape; every answer is checked before it is used.
 */

import { callOf, isRecord } from './apiShape';

/** Takes back what a call added; calling it again does nothing. */
export type Remove = () => void;

export interface AtlasAssetManager {
  /** Opens the asset manager on its Books tab. */
  readonly openBooks: () => void;
  /**
   * Opens the asset manager on its Tokens tab. Atlas's API opens a tab and no more: it can neither search it nor pick
   * tokens in it, so the tokens an import made are not singled out.
   */
  readonly openTokens: () => void;
  /** Closes the asset manager where it is open. */
  readonly close: () => void;
}

/** The layer over one Atlas view where the importer puts its panels. */
export interface OverlayHost {
  /** Takes no pointer events itself, its children do; the same element for every call on the same view. */
  readonly el: HTMLElement;
  /** Calls `listener` once, when the view closes and takes `el` with it. */
  readonly onGone: (listener: () => void) => Remove;
  /** While true, Atlas's view under the layer is inert; false again, or the view closing, ends it. */
  readonly setModal: (modal: boolean) => void;
}

export interface AtlasViews {
  /** Brings an Atlas view to the front and gives its overlay host; `null` where no view could open. */
  readonly overlayHost: () => Promise<OverlayHost | null>;
}

function removeOf(value: unknown): Remove {
  return () => {
    if (typeof value === 'function') Reflect.apply(value, undefined, []);
  };
}

/** An element of any window: one of a popout is no `HTMLElement` of the main window's. */
function isElement(value: unknown): value is HTMLElement {
  return isRecord(value) && value.nodeType === 1 && typeof value.appendChild === 'function';
}

function overlayHostOf(value: unknown): OverlayHost | null {
  if (!isRecord(value) || !isElement(value.el)) return null;
  const onGone = callOf(value, 'onGone');
  const setModal = callOf(value, 'setModal');
  if (!onGone || !setModal) return null;
  return { el: value.el, onGone: (listener) => removeOf(onGone(listener)), setModal: (modal) => void setModal(modal) };
}

/** Atlas's asset manager; `null` where Atlas has not every part of it. */
export function assetManagerOf(api: Record<string, unknown>): AtlasAssetManager | null {
  const open = callOf(api.assetManager, 'open');
  const close = callOf(api.assetManager, 'close');
  if (!open || !close) return null;
  return {
    openBooks: () => void open('books'),
    openTokens: () => void open('tokens'),
    close: () => void close(),
  };
}

/** Atlas's views, for the importer's panels; `null` where Atlas has none. */
export function viewsOf(api: Record<string, unknown>): AtlasViews | null {
  const overlayHost = callOf(api.views, 'overlayHost');
  return overlayHost ? { overlayHost: async () => overlayHostOf(await overlayHost()) } : null;
}
