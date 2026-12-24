import { act } from 'react';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import { BookSessions } from '../../src/book/BookSessions';
import type { BookSession } from '../../src/book/BookSession';
import { BookRests } from '../../src/plugin/bookRests';
import { BookScreens } from '../../src/plugin/BookScreens';
import { ImporterSettings } from '../../src/plugin/importerSettings';
import type { AtlasPlayerView } from '../../src/atlas/atlasPlayerView';
import type { ScreenImporter } from '../../src/ui/screen/ScreenBook';
import { atlasWith, memoryAdapter, memoryApp } from '../scanJob/scanFixtures';
import { atlasSource, memoryLastSystem, storeOn, TEXTS } from '../scanJob/scanJobFixtures';
import { App as ObsidianApp } from '../mocks/obsidian';
import { inPageWorkers, type InPageWorkers } from './inPageWorkers';
import { THEMES, type Theme } from './toolBook';

/**
 * Atlas's DM screen as far as a book shown in it meets it, for browser tests: a pane with Atlas's header over a box
 * the book fills, which stops every key in it as Atlas's does, and the importer's sessions over the plugin's PDF
 * workers (`inPageWorkers`) and a PDF made here: pages of invented headings, text and a shaded box.
 */

export const PAGES = 6;
const WORDS = ['gate', 'mill', 'lantern', 'ridge', 'hollow', 'ember', 'stone', 'river', 'thorn', 'ash', 'bell', 'tower'];

/** A book of `PAGES` pages: a heading, two columns of lines and a box on each, the page's number at its foot. */
export async function screenPdf(): Promise<ArrayBuffer> {
  const doc = await PDFDocument.create();
  const body = await doc.embedFont(StandardFonts.TimesRoman);
  const bold = await doc.embedFont(StandardFonts.TimesRomanBold);
  for (let at = 0; at < PAGES; at++) {
    const page = doc.addPage([612, 792]);
    page.drawText(`The ${WORDS[at % WORDS.length]} of ${WORDS[(at + 5) % WORDS.length]}`, { x: 60, y: 720, size: 26, font: bold });
    page.drawRectangle({ x: 60, y: 520, width: 230, height: 160, color: rgb(0.85, 0.8, 0.7), borderColor: rgb(0.2, 0.2, 0.2), borderWidth: 1 });
    for (let line = 0; line < 38; line++) {
      const words = Array.from({ length: 7 }, (_, word) => WORDS[(at * 7 + line * 3 + word) % WORDS.length]).join(' ');
      page.drawText(words, { x: 320, y: 680 - line * 14, size: 10, font: body });
      if (line > 11) page.drawText(words, { x: 60, y: 680 - line * 14, size: 10, font: body });
    }
    page.drawText(String(at + 1), { x: 300, y: 40, size: 10, font: body });
  }
  return (await doc.save()).slice().buffer;
}

export interface ScreenStage {
  readonly screens: BookScreens;
  readonly workers: InPageWorkers;
  readonly settings: ImporterSettings;
  /** The book's session once it was opened. */
  readonly job: () => BookSession | null;
  readonly sha256: string;
  /** A pane of the DM screen, `width` by `height`, and the box in it under Atlas's header. */
  readonly pane: (width: number, height: number, theme?: Theme) => { readonly pane: HTMLElement; readonly host: HTMLElement };
  readonly dispose: () => Promise<void>;
}

/** `pdf` is the book shown, in place of the one made here. */
export async function screenStage(pdf?: ArrayBuffer, playerView?: AtlasPlayerView | null): Promise<ScreenStage> {
  Object.defineProperty(HTMLElement.prototype, 'win', { configurable: true, get: () => window });
  Object.defineProperty(Node.prototype, 'doc', { configurable: true, get: () => document });
  if (!('createEl' in globalThis)) Reflect.set(globalThis, 'createEl', (tag: string) => document.createElement(tag));
  Object.defineProperty(HTMLElement.prototype, 'setCssProps', {
    configurable: true,
    value(this: HTMLElement, props: Record<string, string>): void {
      for (const [name, value] of Object.entries(props)) this.style.setProperty(name, value);
    },
  });
  const bytes = pdf ?? await screenPdf();
  const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  const workers = inPageWorkers();
  const vault = memoryApp();
  // Obsidian's keymap, which takes the book's Ctrl/Cmd+F while the focus is in the box.
  const obsidian = new ObsidianApp();
  Object.assign(vault.app, { scope: obsidian.scope, keymap: obsidian.keymap });
  const sessions = new BookSessions({
    app: vault.app, workers, ...TEXTS, books: storeOn(memoryAdapter()), atlas: atlasSource(atlasWith(playerView !== undefined ? { playerView } : {}), { app: vault.app }),
    stampOf: () => null, unopened: () => undefined, lastSystem: memoryLastSystem(), extracts: false,
  });
  const settings = new ImporterSettings({ loadData: () => Promise.resolve({ pageTurnAnimation: false, pageTurnSound: false }), saveData: () => Promise.resolve() });
  await settings.load();
  const listeners = new Set<() => void>();
  const library = {
    getSnapshot: () => ({ books: [{ sha256: digest, title: 'Book' }] }),
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    worked: () => undefined,
  };
  const importer = {
    app: vault.app, settings, sessions, library,
    openBook: (sha256: string) => sessions.forBook(sha256) ? Promise.resolve(sessions.forBook(sha256)) : sessions.probe('Book.pdf', { kind: 'vault', path: 'Books/Book.pdf' }, () => Promise.resolve(bytes.slice(0)), sha256),
  } as unknown as ScreenImporter;
  const rests = new BookRests((sha256) => sessions.forBook(sha256)?.rest());
  const screens = new BookScreens(importer, rests);
  const panes: HTMLElement[] = [];
  return {
    screens, workers, settings, sha256: digest,
    job: () => sessions.forBook(digest),
    pane: (width, height, theme = 'dark') => {
      const pane = document.body.appendChild(document.createElement('div'));
      pane.style.cssText = `${THEMES[theme]} position: fixed; left: 24px; top: 24px; width: ${width}px; height: ${height}px; display: flex; flex-direction: column; box-sizing: border-box; border-radius: 12px; overflow: hidden; background: var(--background-primary); color: var(--text-normal); font: 13px sans-serif; --input-height: 30px;`;
      pane.innerHTML = '<div style="display: flex; gap: 12px; align-items: center; padding: 10px 14px; font-weight: 600">Book<span style="flex: 1"></span><span style="font-weight: 400; color: var(--text-muted)">Open book · Link other</span></div>';
      pane.addEventListener('keydown', (event) => event.stopPropagation());
      const host = pane.appendChild(document.createElement('div'));
      host.style.cssText = 'flex: 1 1 auto; min-height: 0; position: relative';
      panes.push(pane);
      return { pane, host };
    },
    dispose: async () => {
      screens.closeAll();
      for (const pane of panes) pane.remove();
      rests.stop();
      await act(async () => sessions.dispose());
    },
  };
}
