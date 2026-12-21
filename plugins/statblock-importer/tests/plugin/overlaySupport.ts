import { act } from 'react';
import { App } from 'obsidian';
import { vi } from 'vitest';
import { AtlasBookNames } from '../../src/atlas/atlasBookNames';
import { assetManagerOf, viewsOf } from '../../src/atlas/atlasViews';
import type { BookSession } from '../../src/book/BookSession';
import type { BookSessions } from '../../src/book/BookSessions';
import type { BookLibrary } from '../../src/library/BookLibrary';
import type { Covers } from '../../src/library/covers';
import { libraryBooks, liveOf } from '../../src/library/libraryModel';
import { PanelLayers } from '../../src/panels/PanelLayers';
import { PANEL_PREFS_KEY } from '../../src/panels/panelPrefs';
import { BookOverlay, type OverlayImporter } from '../../src/plugin/BookOverlay';
import type { ImporterSettings } from '../../src/plugin/importerSettings';
import { atlasWith } from '../scanJob/scanFixtures';
import { atlasStandIn, type AtlasStandIn, type ViewOverlayHost } from '../support/atlasApi';
import { unloadAfterTest } from '../support/unloadAfterTest';

// The book overlay over Atlas's view as its tests drive it: Obsidian's keys, the panels shown, and an importer to show books.

/** Obsidian's key scope as the shared mock keeps it (the plugin's types are Obsidian's own). */
interface KeptScope {
  readonly parent?: KeptScope;
  readonly keys: readonly { readonly modifiers: readonly string[]; readonly key: string; readonly func: (event: KeyboardEvent) => unknown }[];
}

/**
 * A key as Obsidian's keymap hands it on: to the scope pushed last, else the app's, then to their parents; a handler's
 * `false` stops it there. A key no scope stopped goes on to the page, from what has focus.
 */
export function press(app: App, key: string): void {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  const pushed = (app.keymap as unknown as { scopes: KeptScope[] }).scopes;
  for (let scope: KeptScope | undefined = pushed.at(-1) ?? (app.scope as unknown as KeptScope); scope; scope = scope.parent) {
    const binding = scope.keys.find((candidate) => candidate.key === key && candidate.modifiers.length === 0);
    if (binding && binding.func(event) === false) {
      event.preventDefault();
      return;
    }
    if (binding) break;
  }
  act(() => { (document.activeElement ?? document.body).dispatchEvent(event); });
}

/** The panels shown over Atlas's view: each one's frame and the host the book is mounted into. */
export function panels(): { frame: HTMLElement; host: HTMLElement }[] {
  return [...document.querySelectorAll<HTMLElement>('.asi-panel')].map((frame) => ({ frame, host: frame.querySelector<HTMLElement>('.asi-panel__host')! }));
}

/** The page each mounted reader was turned to by a link, in the order of their panels; `null` for one no link turned. */
export function readerPages(): (string | null)[] {
  return [...document.querySelectorAll<HTMLElement>('.asi-panel .where')].map((where) => where.dataset.page ?? null);
}

/** The button named `name` in `root`, by its label or the element its label is in. */
export function button(root: HTMLElement, name: string): HTMLButtonElement {
  const nameOf = (each: HTMLButtonElement): string | null => each.getAttribute('aria-label') ?? document.getElementById(each.getAttribute('aria-labelledby') ?? '')?.textContent ?? null;
  const found = [...root.querySelectorAll<HTMLButtonElement>('button')].find((each) => nameOf(each) === name);
  if (!found) throw new Error(`No button ${name}.`);
  return found;
}

/**
 * The book overlay of an importer whose books' jobs are `jobs`, over Atlas's API 0.3 whose device left its last panel
 * in `mode`; `views` stands in for Atlas's own where a test holds its answers.
 */
export function overlayFor(jobs: readonly (BookSession | null)[], mode: 'floating' | 'full' = 'floating', stand: AtlasStandIn = atlasStandIn(), views: AtlasStandIn['api']['views'] = stand.api.views): { overlay: BookOverlay; app: App; importer: OverlayImporter; stand: AtlasStandIn } {
  const app = new App();
  app.workspace = { on: () => ({}), offref: () => undefined } as unknown as App['workspace'];
  app.saveLocalStorage(PANEL_PREFS_KEY, { mode, rect: null });
  const atlas = atlasWith({ views: viewsOf({ views } as never), assetManager: assetManagerOf(stand.api as never) });
  const sessions = { subscribe: () => () => undefined, forBook: (sha256: string) => jobs.find((job) => job?.sha256 === sha256) ?? null } as unknown as BookSessions;
  const covers = { subscribe: () => () => undefined, getSnapshot: () => new Set<string>(), src: (sha256: string) => `app://covers/${sha256}.png` } as unknown as Covers;
  const books = libraryBooks({ entries: new Map(), live: jobs.flatMap((job) => (job ? [liveOf(job)] : [])), places: new Map(), covers: new Set() });
  const library = { subscribe: () => () => undefined, getSnapshot: () => ({ loaded: true, books }), flush: () => Promise.resolve() } as unknown as BookLibrary;
  const importer: OverlayImporter = {
    app, settings: {} as ImporterSettings, pickPdf: vi.fn(),
    library, sessions, covers,
    openBook: vi.fn(async (sha256: string) => jobs.find((job) => job?.sha256 === sha256) ?? null), findPdf: vi.fn(), openBooks: vi.fn(), atlasNames: new AtlasBookNames(),
  };
  const overlay = unloadAfterTest(new BookOverlay(app, importer, new PanelLayers(app, () => atlas)));
  return { overlay, app, importer, stand };
}

export const settle = (): Promise<void> => act(() => new Promise<void>((resolve) => window.setTimeout(resolve, 20)));

/**
 * Atlas's `views` whose `overlayHost` brings the view forward when asked and answers only when the test lets it:
 * `answer(n)` for the n-th call.
 */
export function heldHosts(stand: AtlasStandIn): { views: AtlasStandIn['api']['views']; answer: (call: number) => Promise<void>; letGo: () => void } {
  const held: (() => void)[] = [];
  let holding = true;
  const overlayHost = (): Promise<ViewOverlayHost | null> => {
    const answer = stand.api.views.overlayHost();
    if (!holding) return answer;
    return new Promise((resolve) => { held.push(() => resolve(answer)); });
  };
  return { views: { overlayHost }, answer: (call) => act(async () => { held[call - 1]?.(); await settleTurn(); }), letGo: () => { holding = false; } };
}

/** Atlas's answer, which comes a task later, and what it sets going. */
const settleTurn = (): Promise<void> => new Promise((resolve) => { setTimeout(resolve, 5); });
