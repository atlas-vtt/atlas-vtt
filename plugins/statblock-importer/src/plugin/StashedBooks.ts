import { View, type App, type WorkspaceLeaf } from 'obsidian';
import type { AtlasSource } from '../atlas/atlas';
import type { StashCardSpec } from '../panels/externalStash';
import { addStashedBook, readStashedBooks, removeStashedBook, removeStashedBookAll, writeStashedBooks } from '../panels/stashedBooks';
import type { BookOverlay, OverlayImporter } from './BookOverlay';
import { viewOf } from './bookViews';
import { coverOf, viewTitle } from './panelFollow';

/** Hooks `BookOverlay` calls when a book view enters or leaves the stash, closes, or is forgotten. */
export interface BookStashLink {
  readonly stashed: (key: string) => void;
  readonly shown: (key: string) => void;
  readonly closed: (key: string) => void;
  readonly forgot: (sha256: string) => void;
}

/** Atlas views over which `PanelStash` can restore without opening a new tab or stealing focus. */
const ATLAS_VIEWS: ReadonlySet<string> = new Set(['atlas-vtt', 'atlas-vtt-dashboard']);

function isAtlasActive(app: App, leaf?: WorkspaceLeaf | null): boolean {
  if (leaf !== undefined) return leaf !== null && ATLAS_VIEWS.has(leaf.view.getViewType());
  const view = app.workspace.getActiveViewOfType(View);
  return view !== null && ATLAS_VIEWS.has(view.getViewType());
}

interface LazyCard {
  readonly remove: () => void;
  readonly stopFollow: () => void;
}

export interface StashedBooksDeps {
  readonly app: App;
  readonly atlas: Pick<AtlasSource, 'getSnapshot' | 'subscribe'>;
  readonly importer: OverlayImporter;
  readonly overlay: Pick<BookOverlay, 'hasView' | 'showView' | 'stashCard' | 'useStash'>;
}

/**
 * Persists stashed book views in device-local storage so the PDF stash survives Obsidian reloads and restarts.
 * Restored books mount lazily as lightweight `PanelStash` cards only when an Atlas tab is active — opening no MuPDF
 * workers or `<BookPage>` roots until the user actually clicks one.
 */
export class StashedBooks implements BookStashLink {
  private keys: string[];
  private readonly cards = new Map<string, LazyCard>();
  private stopped = false;

  constructor(private readonly deps: StashedBooksDeps) {
    this.keys = readStashedBooks(deps.app);
    deps.overlay.useStash(this);
  }

  /** Subscribes to library load, Atlas readiness, and active Atlas tabs; returns a cleanup that keeps saved keys intact. */
  start(): () => void {
    const { app, atlas, importer } = this.deps;
    const stopLibrary = importer.library.subscribe(() => this.restore());
    const stopAtlas = atlas.subscribe(() => this.restore());
    const leafRef = app.workspace.on('active-leaf-change', (leaf) => this.restore(leaf));
    this.restore();
    return () => {
      this.stopped = true;
      stopLibrary();
      stopAtlas();
      app.workspace.offref(leafRef);
      for (const key of [...this.cards.keys()]) this.dropCard(key, true);
    };
  }

  stashed(key: string): void {
    this.dropCard(key, true);
    this.persist(addStashedBook(this.keys, key));
  }

  shown(key: string): void {
    this.dropCard(key, true);
    this.persist(removeStashedBook(this.keys, key));
  }

  closed(key: string): void {
    this.dropCard(key, true);
    this.persist(removeStashedBook(this.keys, key));
  }

  forgot(sha256: string): void {
    for (const key of [...this.cards.keys()]) {
      if (viewOf(key).sha256 === sha256) this.dropCard(key, true);
    }
    this.persist(removeStashedBookAll(this.keys, sha256));
  }

  /** Restores any saved stashed books onto the active Atlas tab as lightweight stash cards. */
  private restore(leaf?: WorkspaceLeaf | null): void {
    if (this.stopped || this.keys.length === 0) return;
    const { app, atlas, importer, overlay } = this.deps;
    const library = importer.library.getSnapshot();
    if (!library.loaded || !atlas.getSnapshot()?.views || !isAtlasActive(app, leaf)) return;
    const known = new Set(library.books.map((book) => book.sha256));
    const valid = this.keys.filter((key) => known.has(viewOf(key).sha256));
    if (valid.length !== this.keys.length) this.persist(valid);
    for (const key of valid) {
      if (this.cards.has(key) || overlay.hasView(key)) continue;
      this.mountLazy(key);
    }
  }

  private mountLazy(key: string): void {
    const { importer, overlay } = this.deps;
    const { sha256, number } = viewOf(key);
    const shownNumber = number > 1 ? number : null;
    const labelOf = (): string => viewTitle(importer, key, shownNumber);
    let stopFollow = (): void => undefined;
    let dismissed = false;
    const spec: StashCardSpec = {
      label: labelOf(),
      cover: coverOf(importer.covers, sha256),
      onShow: () => {
        this.dropCard(key, false);
        this.persist(removeStashedBook(this.keys, key));
        void overlay.showView(key);
      },
      onClose: () => {
        this.dropCard(key, false);
        this.persist(removeStashedBook(this.keys, key));
      },
      onDismiss: () => {
        dismissed = true;
        this.dropCard(key, false);
      },
      onReady: (setMeta) => {
        const update = (): void => setMeta({ label: labelOf(), cover: coverOf(importer.covers, sha256) });
        const stops = [importer.covers.subscribe(update), importer.atlasNames.subscribe(update), importer.library.subscribe(update)];
        stopFollow = () => { for (const stop of stops) stop(); };
      },
    };
    const remove = overlay.stashCard(spec);
    if (!dismissed) this.cards.set(key, { remove, stopFollow: () => stopFollow() });
  }

  private dropCard(key: string, removeFromLayer: boolean): void {
    const entry = this.cards.get(key);
    if (!entry) return;
    this.cards.delete(key);
    entry.stopFollow();
    if (removeFromLayer) entry.remove();
  }

  private persist(next: string[]): void {
    if (next.length === this.keys.length && next.every((each, at) => each === this.keys[at])) return;
    this.keys = next;
    writeStashedBooks(this.deps.app, next);
  }
}
