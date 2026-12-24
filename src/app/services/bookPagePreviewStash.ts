import type { App } from 'obsidian';
import type { BookRect } from '../api/apiBookTypes';
import { bookProvider } from '../books/bookProvider';
import { BookStore } from '../books/BookStore';
import { bookName } from '../books/bookTypes';
import { t } from '../i18n';
import { hotkeyFromEvent, MAP_BLOCKING_OVERLAYS, OVERLAY_HOST_CLASS } from '../keyboard/mapHotkeys';
import { isTextEntryTarget } from '../keyboard/textEntry';
import { everyLevelObjects } from '../levels/levelObjects';
import type { ViewAtlasStore } from '../storeFactory';
import { ownPinName, pinName } from '../tools/pinNames';
import { pinBookPage, samePinLink, type BookPageLink } from '../types/pinLinkTypes';
import { isElement } from '../utils/guards';
import { fitPreviewWindowLayout, type PreviewWindowPlacement } from './previewWindowLayout';

export type FollowPinLink = (onChange: (next: BookPageLink | null) => void) => () => void;

/** Follows a pin's book-page link in `store`, reporting `null` when removed or edited away from a book page. */
export function followPinLink(store: ViewAtlasStore, pinId: string): FollowPinLink {
  return (onChange) => store.subscribe(
    (state) => {
      const pin = everyLevelObjects(state).pins[pinId];
      return pin ? pinBookPage(pin) : null;
    },
    onChange,
    { equalityFn: (a, b) => samePinLink(a ?? undefined, b ?? undefined) },
  );
}

/** Maximum width in pixels of the snapshot sent to the companion's book stash (crisp at full preview size during flight). */
const MAX_THUMBNAIL_WIDTH = 420;
const THUMBNAIL_QUALITY = 0.86;

/**
 * Snapshots the rendered `<canvas>` inside a book page preview host into a small JPEG data URL for the stash card;
 * returns `null` when nothing has been drawn yet or canvas export is unavailable (the provider falls back to the book's cover).
 */
export function snapshotPageCanvas(host: HTMLElement | null): string | null {
  const canvas = host?.querySelector('canvas');
  if (!canvas || canvas.width <= 0 || canvas.height <= 0) return null;
  try {
    const width = Math.min(MAX_THUMBNAIL_WIDTH, canvas.width);
    const height = Math.max(1, Math.round(canvas.height * (width / canvas.width)));
    const thumb = canvas.ownerDocument.createElement('canvas');
    thumb.width = width;
    thumb.height = height;
    const ctx = thumb.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(canvas, 0, 0, width, height);
    const dataUrl = thumb.toDataURL('image/jpeg', THUMBNAIL_QUALITY);
    return dataUrl.startsWith('data:image/') ? dataUrl : null;
  } catch {
    return null;
  }
}

/**
 * Label shown on the stashed card of a pinned book-page preview: the pin's own name when the GM named it, else the
 * book's library name paired with the page number, falling back to the page label alone.
 */
export function stashPageLabel(app: App, store: ViewAtlasStore, pinId: string, link: BookPageLink): string {
  const pin = everyLevelObjects(store.getState()).pins[pinId];
  const custom = pin ? ownPinName(pin) : null;
  if (custom) return custom;
  const pageLabel = t('pin.bookPage', { page: link.page });
  const book = app.vault?.adapter ? BookStore.forApp(app).get(link.book) : undefined;
  if (book) return `${bookName(book)} · ${pageLabel}`;
  return pin ? pinName(pin) : pageLabel;
}

/** Bare `M` stashes and bare `W` closes a focused or hovered pinned book-page preview; modified keys (including Shift) and text fields are ignored, and non-Latin layouts match physical `KeyM`/`KeyW`. */
export function pagePreviewHotkey(event: KeyboardEvent, doc: Document = activeDocument): 'stash' | 'close' | null {
  if (event.defaultPrevented || event.repeat || event.isComposing) return null;
  if (isTextEntryTarget(event.target) || isTextEntryTarget(doc.activeElement)) return null;
  const key = hotkeyFromEvent(event);
  if (key === 'm') return 'stash';
  if (key === 'w') return 'close';
  return null;
}

function previewZIndex(element: HTMLElement): number {
  const z = Number.parseInt(element.style.zIndex, 10);
  return Number.isFinite(z) ? z : 0;
}

function topMostPreview(elements: readonly HTMLElement[]): HTMLElement | null {
  let best: HTMLElement | null = null;
  for (const el of elements) {
    if (!best || previewZIndex(el) >= previewZIndex(best)) best = el;
  }
  return best;
}

/**
 * Whether `element` owns a bare `M`/`W` key press now: its leaf (when inside one) is active, no blocking overlay or
 * plugin overlay owns the surface/event, and either `element` is the top-most hovered preview or (when no visible
 * preview is hovered) it holds focus.
 */
export function ownsPagePreviewHotkey(element: HTMLElement, event?: KeyboardEvent): boolean {
  const doc = element.ownerDocument;
  const leaf = element.closest('.workspace-leaf');
  if (leaf && !leaf.classList.contains('mod-active')) return false;
  if (element.closest('[inert]') || doc.querySelector(MAP_BLOCKING_OVERLAYS)) return false;
  const pluginOverlay = `.${OVERLAY_HOST_CLASS}`;
  if (event && isElement(event.target) && event.target.closest(pluginOverlay)) return false;
  if (doc.activeElement?.closest(pluginOverlay)) return false;
  const scope: ParentNode = leaf ?? doc;
  const visible = [...scope.querySelectorAll<HTMLElement>('.atlas-page-preview-window:not(.is-stashed)')];
  const hovered = visible.filter((candidate) => candidate.matches(':hover'));
  if (hovered.length > 0) return topMostPreview(hovered) === element;
  return element.contains(doc.activeElement);
}

/** Listens for capture-phase `keydown` on `element`'s window so `M`/`W` work on both focused and hovered pinned previews. */
export function bindPagePreviewHotkeys(element: HTMLElement, onKey: (event: KeyboardEvent) => void): () => void {
  const win = element.ownerDocument.defaultView ?? window;
  win.addEventListener('keydown', onKey, { capture: true });
  return () => win.removeEventListener('keydown', onKey, { capture: true });
}

/** Screen-space viewport rect of a visible preview element, or `null` when hidden/unlaid-out. */
export function previewScreenRect(element: HTMLElement | null): BookRect | null {
  const box = element?.getBoundingClientRect();
  return box && box.width > 0 && box.height > 0 ? { x: box.left, y: box.top, width: box.width, height: box.height } : null;
}

/** Outer corner radius of `element` in CSS pixels, or `null` when unavailable. */
export function previewCornerRadius(element: HTMLElement | null): number | null {
  if (!element) return null;
  const radius = Number.parseFloat(element.ownerDocument.defaultView?.getComputedStyle(element).borderTopLeftRadius ?? '');
  return Number.isFinite(radius) && radius >= 0 ? radius : null;
}

/** Screen-space viewport rect where a pinned preview will stand when restored, even while `display: none`. */
export function previewTargetRect(root: HTMLElement | null, placement: PreviewWindowPlacement | null): BookRect | null {
  const layout = placement?.getLayout();
  if (!layout || !root) return null;
  const area = root.getBoundingClientRect();
  const shown = fitPreviewWindowLayout(layout, { width: root.clientWidth, height: root.clientHeight });
  return shown.width > 0 && shown.height > 0 ? { x: area.left + shown.left, y: area.top + shown.top, width: shown.width, height: shown.height } : null;
}

/** Builds stash-flight geometry for `element` (`includeFrom = false` skips the fly-in on reload restore). */
export function pageStashFlight(element: HTMLElement | null, root: HTMLElement | null, placement: PreviewWindowPlacement | null, includeFrom: boolean): PageStashFlight {
  return { from: includeFrom ? previewScreenRect(element) : null, corner: previewCornerRadius(element), target: () => previewTargetRect(root, placement) };
}

/** Optional geometry for flying a pinned book-page preview into and out of the book stash. */
export interface PageStashFlight {
  readonly from: BookRect | null;
  readonly corner: number | null;
  readonly target: () => BookRect | null;
}

/**
 * Registers a stashed book-page preview card with the active book provider and returns its remover, or `null` when no
 * provider supports stashing, the provider threw/returned a non-function, or a callback fired synchronously.
 */
export function registerPageStash(
  bookId: string,
  label: string,
  host: HTMLElement | null,
  callbacks: { readonly onShow: () => void; readonly onClose: () => void },
  flight?: PageStashFlight,
): (() => void) | null {
  const provider = bookProvider.get();
  if (!provider?.stashPage) return null;
  let active = true;
  let remove: unknown;
  try {
    remove = provider.stashPage({
      bookId,
      label,
      thumbnail: snapshotPageCanvas(host),
      ...(flight?.from && { from: flight.from }),
      ...(flight?.corner !== null && flight?.corner !== undefined && { corner: flight.corner }),
      ...(flight && { target: flight.target }),
      onShow: () => { active = false; callbacks.onShow(); },
      onClose: () => { active = false; callbacks.onClose(); },
    });
  } catch {
    return null;
  }
  if (typeof remove !== 'function') return null;
  const remover = remove as () => void;
  if (!active) {
    remover();
    return null;
  }
  return remover;
}
