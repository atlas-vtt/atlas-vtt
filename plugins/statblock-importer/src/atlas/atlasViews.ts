/**
 * Atlas's asset manager, which the importer opens on Atlas's Books tab and closes before a panel shows, and the layer
 * Atlas lays over one of its views for plugins' panels (API 0.3). Read by shape; every answer is checked before it is used.
 */

import { callOf, removeOf, isRecord } from './apiShape';

/** Takes back what a call added; calling it again does nothing. */
export type Remove = () => void;

export interface AtlasAssetManager {
  /** Opens the asset manager on its Books tab. */
  readonly openBooks: () => void;
  /**
   * Opens the asset manager on its Tokens tab with the tokens `ids` selected and in view, their collection shown; an
   * Atlas older than that takes the tab alone, as its `open` reads no more.
   */
  readonly openTokens: (ids?: readonly string[]) => void;
  /**
   * Opens Atlas's token editor on the tokens `ids`, and answers once it was closed; absent where Atlas has none to open.
   */
  readonly editTokens?: (ids: readonly string[]) => Promise<void>;
  /** Opens the asset manager on its Maps tab, optionally highlighting `ids`. */
  readonly openMaps?: (ids?: readonly string[]) => void;
  /** Opens the asset manager on its Scenes tab, optionally highlighting `ids`. */
  readonly openScenes?: (ids?: readonly string[]) => void;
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
  const editTokens = callOf(api.assetManager, 'editTokens');
  if (!open || !close) return null;
  return {
    openBooks: () => void open('books'),
    openTokens: (ids) => void open('tokens', ...(ids && ids.length > 0 ? [{ ids: [...ids] }] : [])),
    ...(editTokens ? { editTokens: async (ids: readonly string[]) => void (await editTokens([...ids])) } : {}),
    openMaps: (ids) => void open('maps', ...(ids && ids.length > 0 ? [{ ids: [...ids] }] : [])),
    openScenes: (ids) => void open('scenes', ...(ids && ids.length > 0 ? [{ ids: [...ids] }] : [])),
    close: () => void close(),
  };
}

/** Atlas's views, for the importer's panels; `null` where Atlas has none. */
export function viewsOf(api: Record<string, unknown>): AtlasViews | null {
  const overlayHost = callOf(api.views, 'overlayHost');
  return overlayHost ? { overlayHost: async () => overlayHostOf(await overlayHost()) } : null;
}
