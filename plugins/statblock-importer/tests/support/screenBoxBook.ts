import { act } from 'react';
import { vi } from 'vitest';
import { BookLibrary } from '../../src/library/BookLibrary';
import { Covers } from '../../src/library/covers';
import { BookRests } from '../../src/plugin/bookRests';
import { BookScreens } from '../../src/plugin/BookScreens';
import { ImporterSettings } from '../../src/plugin/importerSettings';
import { pdfVault } from '../library/librarySupport';
import { App as ObsidianApp } from '../mocks/obsidian';
import { memoryApp, tokenLibrary } from '../scanJob/scanFixtures';
import { BOOK_PATH, openBook, type OpenedBook } from '../tokens/tokenBookRig';
import { unloadAfterTest } from './unloadAfterTest';

/**
 * A book read in a box of Atlas's DM screen, as `BookProvider.show` puts it there, for jsdom tests: its keys heard in the
 * box under a pane that stops every key as Atlas's does. jsdom lays nothing out: the box is 1,600 pixels wide, a page 300
 * by 400. A test restores the mocks and empties the document after each case.
 */

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

const PAGE_BOX = { left: 0, top: 0, right: 300, bottom: 400, x: 0, y: 0, width: 300, height: 400, toJSON: () => ({}) };

function layOut(): void {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1600);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(1000);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(PAGE_BOX);
  Object.defineProperty(HTMLElement.prototype, 'win', { configurable: true, get: () => window });
  // Obsidian's way to set an element's CSS variables.
  Object.defineProperty(HTMLElement.prototype, 'setCssProps', {
    configurable: true,
    value(this: HTMLElement, props: Record<string, string>): void {
      for (const [name, value] of Object.entries(props)) this.style.setProperty(name, value);
    },
  });
  vi.stubGlobal('ResizeObserver', class {
    observe(): void {}
    disconnect(): void {}
  });
}

export const settle = (): Promise<void> => act(async () => new Promise((done) => setTimeout(done, 0)));

export interface Screen {
  readonly rig: OpenedBook;
  readonly library: BookLibrary;
  readonly screens: BookScreens;
  /** Atlas's pane, which stops every key in it from going further, and the box the book is shown in. */
  readonly pane: HTMLElement;
  readonly host: HTMLElement;
  /** The keys that went past the box to the pane. */
  readonly reached: string[];
  readonly vault: ReturnType<typeof memoryApp>;
}

export async function screen(addedTo?: string): Promise<Screen> {
  layOut();
  const vault = memoryApp();
  const obsidian = new ObsidianApp();
  Object.assign(vault.app, { scope: obsidian.scope, keymap: obsidian.keymap });
  const rig = await openBook({ library: tokenLibrary(), app: vault.app, ...(addedTo !== undefined && { addedTo }) });
  const library = new BookLibrary({ books: rig.books, covers: new Covers(rig.books.covers), sessions: rig.sessions, vault: () => pdfVault({ [BOOK_PATH]: rig.job.sha256 }), coverOf: async (_sha, data) => data });
  await library.load();
  const settings = new ImporterSettings({ loadData: () => Promise.resolve(null), saveData: () => Promise.resolve() });
  await settings.load();
  settings.setPageTurnAnimation(false);
  const importer = { app: vault.app, settings, library, sessions: rig.sessions, openBook: (sha256: string) => Promise.resolve(rig.sessions.forBook(sha256)) };
  const screens = new BookScreens(importer, new BookRests(() => undefined));
  // A mark made in the box waits for its save on Node's clock, which outlives the test's page.
  unloadAfterTest(() => screens.closeAll(), rig.sessions, library);
  const pane = document.body.appendChild(document.createElement('div'));
  const reached: string[] = [];
  pane.addEventListener('keydown', (event) => {
    reached.push(event.key);
    event.stopPropagation();
  });
  const host = pane.appendChild(document.createElement('div'));
  return { rig, library, screens, pane, host, reached, vault };
}

export function press(target: Element | null, key: string): void {
  act(() => {
    target?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  });
}

