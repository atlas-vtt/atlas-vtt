import type { App } from 'obsidian';
import { bookProvider } from '../books/bookProvider';
import { BookStore } from '../books/BookStore';
import { bookName } from '../books/bookTypes';
import { t } from '../i18n';
import { isTextEntryTarget } from '../keyboard/textEntry';
import { everyLevelObjects } from '../levels/levelObjects';
import type { ViewAtlasStore } from '../storeFactory';
import { ownPinName, pinName } from '../tools/pinNames';
import { pinBookPage, samePinLink, type BookPageLink } from '../types/pinLinkTypes';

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

/** Maximum width in pixels of the miniature snapshot sent to the companion's book stash. */
const MAX_THUMBNAIL_WIDTH = 180;
const THUMBNAIL_QUALITY = 0.82;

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

/** Bare `M` stashes and bare `W` closes a focused or hovered pinned book-page preview; modified keys and text fields are ignored. */
export function pagePreviewHotkey(event: KeyboardEvent, doc: Document = activeDocument): 'stash' | 'close' | null {
  if (event.defaultPrevented || event.repeat || event.isComposing) return null;
  if (event.ctrlKey || event.metaKey || event.altKey) return null;
  if (isTextEntryTarget(event.target) || isTextEntryTarget(doc.activeElement)) return null;
  const lower = event.key.toLowerCase();
  if (lower === 'm') return 'stash';
  if (lower === 'w') return 'close';
  return null;
}

/** Whether `element` owns a bare `M`/`W` key press now: either it holds focus or the pointer hovers directly over it. */
export function ownsPagePreviewHotkey(element: HTMLElement): boolean {
  const doc = element.ownerDocument;
  if (element.contains(doc.activeElement)) return true;
  if (!element.matches(':hover')) return false;
  return !doc.querySelector('.modal-container, .prompt, .suggestion-container, .menu, .atlas-asset-manager-modal, [aria-modal="true"]');
}

/** Listens for capture-phase `keydown` on `element`'s window so `M`/`W` work on both focused and hovered pinned previews. */
export function bindPagePreviewHotkeys(element: HTMLElement, onKey: (event: KeyboardEvent) => void): () => void {
  const win = element.ownerDocument.defaultView ?? window;
  win.addEventListener('keydown', onKey, { capture: true });
  return () => win.removeEventListener('keydown', onKey, { capture: true });
}

/**
 * Registers a stashed book-page preview card with the active book provider and returns its remover, or `null` when no
 * provider supports stashing or a callback fired synchronously during registration.
 */
export function registerPageStash(
  bookId: string,
  label: string,
  host: HTMLElement | null,
  callbacks: { readonly onShow: () => void; readonly onClose: () => void },
): (() => void) | null {
  const provider = bookProvider.get();
  if (!provider?.stashPage) return null;
  let active = true;
  const remove = provider.stashPage({
    bookId,
    label,
    thumbnail: snapshotPageCanvas(host),
    onShow: () => { active = false; callbacks.onShow(); },
    onClose: () => { active = false; callbacks.onClose(); },
  });
  if (!active) {
    remove();
    return null;
  }
  return remove;
}
