import { t } from '../i18n';
import type { PanelHandle } from '../panels/LayerPanel';
import { viewOf } from './bookViews';
import { extractsIn } from './extracts';
import type { OverlayImporter } from './BookOverlay';
import type { BookName } from '../ui/panel/PanelContext';

/** What a book's panel follows of the importer: the covers drawn, and the names Atlas's library and the importer's give. */
export interface Followed {
  readonly covers: { subscribe(listener: () => void): () => void };
  readonly names: readonly { subscribe(listener: () => void): () => void }[];
}

/** The panel's stash card shows the book's cover as it is drawn and forgotten; it opened with the cover of its mount. */
export function followCover(followed: Followed, cover: () => string | null, panel: Pick<PanelHandle, 'setCover'>): () => void {
  let shown = cover();
  return followed.covers.subscribe(() => {
    const now = cover();
    if (now === shown) return;
    shown = now;
    panel.setCover(now);
  });
}

/**
 * The book's name in its panel, its page and its stash card follows the book's in Atlas's library: known once Atlas has
 * listed it, and renamed there; and the number of its view where the book shows more than one. The panel opened with
 * the name of its mount. `refresh` names it anew at once, as a view of the book opens or closes.
 */
export function followName(followed: Followed, title: () => string, panel: Pick<PanelHandle, 'setLabel'>): BookName & { readonly stop: () => void; readonly refresh: () => void } {
  let shown = title();
  const listeners = new Set<() => void>();
  const follow = (): void => {
    const now = title();
    if (now === shown) return;
    shown = now;
    panel.setLabel(now);
    for (const listener of [...listeners]) listener();
  };
  const stops = followed.names.map((names) => names.subscribe(follow));
  return {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => shown,
    stop: () => stops.forEach((stop) => stop()),
    refresh: follow,
  };
}

/** The book's cover as the panel's stash card shows it; `null` until it is drawn. */
export function coverOf(covers: OverlayImporter['covers'], sha256: string): string | null {
  return covers.getSnapshot().has(sha256) ? covers.src(sha256) : null;
}

/** A view's name: the book's, as Atlas's library names it, with the view's number where `number` is given. */
export function viewTitle(importer: Pick<OverlayImporter, 'atlasNames' | 'library' | 'sessions'>, key: string, number: number | null): string {
  const { sha256 } = viewOf(key);
  const named = importer.atlasNames.name(sha256);
  const name = named ?? importer.library.getSnapshot().books.find((book) => book.sha256 === sha256)?.title ?? t(extractsIn(importer.sessions) ? 'shell.tabTitleEmpty' : 'tokens.untitled');
  return number === null ? name : t('panel.viewName', { name, number });
}
