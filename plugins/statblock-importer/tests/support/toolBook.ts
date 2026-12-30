import type { DiceRollOptions } from '../../src/atlas/atlasDice';
import type { AtlasMaps } from '../../src/atlas/atlasMaps';
import type { CutClient } from '../../src/cutOut/work/CutClient';
import type { Shelf } from '../../src/shelf/Shelf';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Scope } from 'obsidian';
import { BookSessions } from '../../src/book/BookSessions';
import type { BookSession } from '../../src/book/BookSession';
import type { PdfWorkers } from '../../src/book/pdfDocument';
import type { OutlineEntry } from '../../src/source/pdfTypes';
import { PanelButtons } from '../../src/panels/PanelButtons';
import { ImporterSettings } from '../../src/plugin/importerSettings';
import { PlaceInbox } from '../../src/read/placeInbox';
import type { PageLayout } from '../../src/read/spreads';
import { BookShell } from '../../src/ui/panel/BookShell';
import type { KeptView } from '../../src/ui/panel/keptView';
import { PanelProvider } from '../../src/ui/panel/PanelContext';
import { registerScanKeys, ScanKeys } from '../../src/ui/read/scanKeys';
import type { PdfWorkerClient } from '../../src/worker/PdfWorkerClient';
import type { WorkerRequest } from '../../src/worker/protocol';
import { widthOf } from '../../src/panels/panelShape';
import { bookPages, PAGE } from '../ui/pageTurnScene';
import { atlasSource, storeOn, TEXTS } from '../scanJob/scanJobFixtures';
import { atlasWith, memoryAdapter, memoryApp, tokenLibrary } from '../scanJob/scanFixtures';
import { App as ObsidianApp } from '../mocks/obsidian';
import { info } from './jobFixtures';
import { withPictures, type PageDraws } from './pagePictures';
import { panelOf } from './panelStandIn';
import { standInHandout } from './standInHandout';
import { bookRolls } from './standInRolls';

/**
 * A real book in a real shell, in the browser: the importer's sessions of a build that makes tokens alone (or of one
 * that extracts statblocks, `extracts`), over PDF
 * workers that draw each page as a page of a book and read one line of text on it, in a panel framed as Atlas's
 * layer frames it, its window buttons included. It counts what it asked the workers to render.
 */

export const PAGES = 12;
/** A line of text on every page, where the page's text layer sets it. */
const LINE = { text: 'Open the gate', first: 0, boxes: Array.from({ length: 13 }, (_, at) => [72 + at * 9, 100, 81 + at * 9, 112]).flat(), box: [72, 100, 189, 112] as const, dir: [1, 0] as const };

export const THEMES = {
  dark: '--background-primary: #1e1e1e; --background-secondary: #161616; --background-modifier-hover: rgb(255 255 255 / 7%); --background-modifier-active-hover: rgb(255 255 255 / 12%); --background-modifier-border: #363636; --background-modifier-form-field: #262626; --divider-color: #333; --text-normal: #dadada; --text-muted: #9a9a9a; --text-faint: #666; --text-on-accent: #fff; --interactive-accent: #7a6ae6; --interactive-normal: #2a2a2a; --interactive-hover: #303030; --mono-100: #fff; --mono-0: #000; --font-normal: 400; --font-medium: 500; --font-semibold: 600; color-scheme: dark;',
  light: '--background-primary: #ffffff; --background-secondary: #f4f4f4; --background-modifier-hover: rgb(0 0 0 / 6%); --background-modifier-active-hover: rgb(0 0 0 / 10%); --background-modifier-border: #e0e0e0; --background-modifier-form-field: #fff; --divider-color: #e3e3e3; --text-normal: #222; --text-muted: #5c5c5c; --text-faint: #999; --text-on-accent: #fff; --interactive-accent: #7a6ae6; --interactive-normal: #f2f2f2; --interactive-hover: #e9e9e9; --mono-100: #000; --mono-0: #fff; --font-normal: 400; --font-medium: 500; --font-semibold: 600; color-scheme: light;',
} as const;

export type Theme = keyof typeof THEMES;

/** Where the panel stands in the view: floating at a size, or over the whole view. */
export interface ToolBookPlace {
  readonly mode: 'floating' | 'full';
  readonly width?: number;
  readonly height?: number;
  readonly theme?: Theme;
  readonly bookOnly?: boolean;
  readonly layout?: PageLayout;
  /** The page it opens at, as the book was left. */
  readonly page?: number;
  /** A build that extracts statblocks, where the book was never read for them. */
  readonly extracts?: boolean;
  /** An Atlas with no player view (`false`), as one older than it. */
  readonly playerView?: boolean;
  /** Atlas's library maps API, where the test enables Create Map. */
  readonly libraryMaps?: AtlasMaps | null;
  /** An Atlas with no dice roller (`false`), as one older than it. */
  readonly dice?: boolean;
  /** The Atlas collection the book is in; none by default. */
  readonly collectionId?: string;
  /** Atlas holds each picture it is to show until `letShow` (`true`), as a slow one does. */
  readonly holdShow?: boolean;
  /** Milliseconds each region of a page takes to draw, as the PDF's worker takes them; none by default. */
  readonly regionMs?: number;
  /** The PDF's outline, which the side panel lists as its contents; none by default. */
  readonly outline?: readonly OutlineEntry[];
  /** A PDF read by `workers` (the plugin's own, as `inPageWorkers`), in place of the drawn pages. */
  readonly pdf?: { readonly bytes: ArrayBuffer; readonly sha256: string; readonly workers: PdfWorkers };
  /** The library's books for a search of all of them, where the test has some. */
  readonly shelf?: () => Shelf | null;
  /** The pages' paper; a book's warm paper by default. */
  readonly paper?: string;
  /** The images each page draws, painted on it as pictures; none by default. */
  readonly imageDraws?: PageDraws;
  /** What the book's view leaves for its next view (`keptView.ts`), as a panel over Atlas's view has it. */
  readonly kept?: KeptView;
  /** Cuts the figures out of the book's squares; nothing does by default. */
  readonly cutter?: Pick<CutClient, 'ask' | 'point'>;
}

/** A picture Atlas was handed to show the players. */
export interface Shown {
  readonly image: ArrayBuffer;
  readonly name: string;
}

/** A region of a page drawn on its own, at its scale in pixels per point. */
export interface Region {
  readonly page: number;
  readonly rect: readonly number[];
  readonly scale: number;
}

/** A dice roll Atlas was asked to make. */
export interface RolledDice {
  readonly formula: string;
  readonly options?: DiceRollOptions;
}

export interface ToolBook {
  readonly job: BookSession;
  readonly frame: HTMLElement;
  readonly host: HTMLElement;
  readonly keys: ScanKeys;
  readonly settings: ImporterSettings;
  /** The pages rendered whole, in the order the workers were asked. */
  readonly renders: number[];
  /** The regions of pages rendered, in order. */
  readonly regions: Region[];
  /** What Atlas showed the players, in order. */
  readonly shown: Shown[];
  /** What Atlas was asked to roll, in order. */
  readonly rolls: RolledDice[];
  /** The handout players are shown, as Atlas keeps it: one shown from elsewhere in Atlas, or taken back in its bar (`set`). */
  readonly handout: { readonly shown: () => boolean; readonly set: (shown: boolean) => void };
  /** Atlas shows what it held (`holdShow`). */
  readonly letShow: () => void;
  /** Escape pressed in the panel, as Obsidian hands it to the book's scope: whether the book took it. */
  readonly escape: () => boolean;
  /** `key` pressed on the pages, plain or with Ctrl/Cmd (`mod`), as Obsidian hands it to the book's scope: whether the book took it. */
  readonly press: (key: string, mod?: boolean) => boolean;
  readonly unmount: () => Promise<void>;
}

/** PDF workers that draw each page as a page of a book and read one line of text on it, counting what they render. */
export async function pageWorkers(renders: number[], regions: Region[], regionMs = 0, outline: readonly OutlineEntry[] = [], paper?: string, draws: PageDraws = {}): Promise<PdfWorkers> {
  const pictures = await withPictures(await bookPages(PAGES, paper), draws);
  const answer = async (request: WorkerRequest): Promise<unknown> => {
    switch (request.method) {
      case 'open': return { kind: 'opened', info: { ...info(PAGES), outline, pages: Array.from({ length: PAGES }, () => ({ ...PAGE, mediaBox: [0, 0, PAGE.width, PAGE.height] as const })), sha256: new TextDecoder().decode(request.file as ArrayBuffer) } };
      case 'render': {
        const picture = pictures[request.page];
        if (!picture?.bitmap) throw new Error(`no page ${request.page}`);
        const [x0, y0, x1, y1] = request.rect ?? [0, 0, PAGE.width, PAGE.height];
        const across = picture.width / PAGE.width;
        if (request.rect && regionMs > 0) await new Promise((done) => setTimeout(done, regionMs));
        if (!request.rect) renders.push(request.page);
        else regions.push({ page: request.page, rect: request.rect, scale: request.scale });
        // A region is drawn at its scale, as the PDF's worker draws it; a page at the picture's size, which its canvas fits.
        const resized = request.rect ? { resizeWidth: Math.round((x1 - x0) * request.scale), resizeHeight: Math.round((y1 - y0) * request.scale), resizeQuality: 'high' as const } : {};
        const bitmap = await createImageBitmap(picture.bitmap, x0 * across, y0 * across, (x1 - x0) * across, (y1 - y0) * across, resized);
        return { width: bitmap.width, height: bitmap.height, bitmap, rgba: null };
      }
      case 'reader-page': return { lines: [LINE], links: [], toPage: [1, 0, 0, -1, 0, PAGE.height] };
      case 'scan-layer': return [];
      case 'image-draws': return draws[request.page] ?? [];
      // What lies on it is for the test's `cutter` to say.
      case 'page-art': return { source: 'painted', bare: { width: 1, height: 1, rgba: new Uint8ClampedArray(4) }, art: null, known: { width: 1, height: 1, data: new Uint8Array(1) }, print: [] };
      default: throw new Error(`The workers here do not answer ${request.method}.`);
    }
  };
  return {
    create: () => ({ start: () => undefined, dispose: () => undefined, call: answer }) as unknown as PdfWorkerClient,
    release: () => undefined,
  };
}

/** The book open in its panel, laid out by the importer's stylesheet in `place`. */
export async function openToolBook({ mode, width = 1100, height = 700, theme = 'dark', bookOnly = false, layout = 'spread', page = 0, extracts = false, playerView = true, libraryMaps = null, dice = true, collectionId, holdShow = false, regionMs = 0, outline = [], pdf, paper, imageDraws = {}, shelf, kept, cutter }: ToolBookPlace): Promise<ToolBook> {
  const renders: number[] = [];
  const regions: Region[] = [];
  const shown: Shown[] = [];
  const rolls: RolledDice[] = [];
  const handouts = standInHandout();
  const held: (() => void)[] = [];
  const showImage = async (image: ArrayBuffer, name: string): Promise<boolean> => {
    if (holdShow) await new Promise<void>((done) => held.push(done));
    shown.push({ image, name });
    handouts.set(true);
    return true;
  };
  // Obsidian gives every element its window and document, and the window its `createEl`.
  Object.defineProperty(HTMLElement.prototype, 'win', { configurable: true, get: () => window });
  Object.defineProperty(Node.prototype, 'doc', { configurable: true, get: () => document });
  if (!('createEl' in globalThis)) Reflect.set(globalThis, 'createEl', (tag: string) => document.createElement(tag));
  const vault = memoryApp();
  // Obsidian's root scope and keymap, which a field of the book pushes its own scope onto while it has the focus.
  const obsidian = new ObsidianApp();
  Object.assign(vault.app, { scope: obsidian.scope, keymap: obsidian.keymap });
  // Pictures an import writes are kept as their bytes, beside the vault's notes.
  const binaries = new Map<string, ArrayBuffer>();
  Object.assign(vault.app.vault, {
    createBinary: async (path: string, data: ArrayBuffer) => {
      await vault.app.vault.create(path, '');
      binaries.set(path, data);
    },
    readBinary: async (file: { path: string }) => binaries.get(file.path) ?? new ArrayBuffer(0),
    modifyBinary: async (file: { path: string }, data: ArrayBuffer) => void binaries.set(file.path, data),
  });
  const sessions = new BookSessions({
    app: vault.app, workers: pdf?.workers ?? await pageWorkers(renders, regions, regionMs, outline, paper, imageDraws), ...TEXTS, books: storeOn(memoryAdapter()), atlas: atlasSource(atlasWith({
      tokens: tokenLibrary(),
      playerView: playerView ? { showImage, handout: { shown: handouts.shown, subscribe: handouts.subscribe, takeBack: () => handouts.set(false) } } : null,
      libraryMaps,
      dice: dice ? {
        roll: (formula, options) => {
          rolls.push(options !== undefined ? { formula, options } : { formula });
          return true;
        },
        rolls: bookRolls,
      } : null,
    }), { app: vault.app }),
    stampOf: () => null, unopened: () => undefined, ...(extracts ? {} : { extracts: false as const }), ...(shelf ? { shelf } : {}), ...(cutter ? { cutter } : {}),
  });
  const read = (): Promise<ArrayBuffer> => Promise.resolve(pdf ? pdf.bytes.slice(0) : new TextEncoder().encode('b'.repeat(64)).buffer as ArrayBuffer);
  const job = await sessions.probe('Book.pdf', { kind: 'vault', path: 'Books/Book.pdf' }, read, pdf?.sha256 ?? 'b'.repeat(64));
  if (!job) throw new Error('The book did not open.');
  job.reader.edit({ type: 'view', page });
  // How the book's panel was left showing it, the book's own choices.
  job.reader.edit({ type: 'zen', zen: bookOnly });
  job.reader.edit({ type: 'layout', layout });
  const settings = new ImporterSettings({ loadData: () => Promise.resolve({}), saveData: () => Promise.resolve() });
  await settings.load();
  const layer = document.body.appendChild(document.createElement('div'));
  layer.className = 'asi-importer asi-panel-layer';
  layer.style.cssText = `${THEMES[theme]} position: fixed; inset: 0; font-family: sans-serif; font-size: 13px; --input-height: 30px; --radius-m: 8px; --radius-l: 12px;`;
  const floating = mode === 'floating' ? `left: 40px; top: 30px; width: ${width}px; height: ${height}px` : '';
  layer.innerHTML = `<div class="asi-panels"><div class="asi-panel" data-place="${mode}" data-mode="${mode}" style="${floating}"><div class="asi-panel__host asi-importer asi-view" data-atlas-panel="${mode}" tabindex="-1"></div><div class="asi-panel__controls"></div></div></div>`;
  const frame = layer.querySelector<HTMLElement>('.asi-panel');
  const host = layer.querySelector<HTMLElement>('.asi-panel__host');
  const controls = layer.querySelector<HTMLElement>('.asi-panel__controls');
  if (!frame || !host || !controls) throw new Error('no panel');
  // As Atlas's layer shapes a floating panel: its pages' shape at its height, its box again once that goes.
  let boxWidth = width;
  const setShape = (shape: Parameters<typeof widthOf>[0] | null): void => {
    if (mode !== 'floating') return;
    frame.toggleAttribute('data-shaped', shape !== null);
    frame.style.width = `${shape ? widthOf(shape, height) : boxWidth}px`;
  };
  // As Atlas's layer widens a floating panel (`PanelHandle.widen`): where the window has the room, from its left edge or around its middle.
  const canWiden = (by: number, from: 'middle' | 'start' = 'middle'): boolean => mode === 'floating' && (from === 'middle' ? boxWidth + by <= window.innerWidth : 40 + boxWidth + by <= window.innerWidth);
  const widen = (by: number, from: 'middle' | 'start' = 'middle'): boolean => {
    if (!canWiden(by, from)) return false;
    boxWidth += by;
    frame.style.width = `${boxWidth}px`;
    if (from === 'middle') frame.style.left = `${40 - by / 2}px`;
    return true;
  };
  const keys = new ScanKeys();
  const bound = new Map<string, (event: KeyboardEvent) => unknown>();
  registerScanKeys({ register: (modifiers: string[], key: string, func: (event: KeyboardEvent) => unknown) => bound.set(`${modifiers.join('+')}|${key}`, func), unregister: () => undefined } as unknown as Scope, keys);
  const root = createRoot(host);
  const buttons = createRoot(controls);
  await act(async () => {
    root.render(React.createElement(PanelProvider, { value: panelOf(job, { app: vault.app, settings, keys, setShape, widen, canWiden, collectionId: () => collectionId ?? null, ...(kept && { kept }) }), children: React.createElement(BookShell, { inbox: new PlaceInbox() }) }));
    buttons.render(React.createElement(PanelButtons, { mode, disabled: false, onPlace: () => undefined }));
  });
  const drawn = (): number => host.querySelectorAll('.asi-reader-page canvas[data-drawn]').length;
  for (let tries = 0; tries < 200 && drawn() < 2; tries++) await act(async () => new Promise((done) => setTimeout(done, 20)));
  return {
    handout: handouts,
    job, frame, host, keys, settings, renders, regions, shown, rolls,
    letShow: () => {
      for (const done of held.splice(0)) done();
    },
    escape: () => {
      let taken = false;
      act(() => {
        const func = bound.get('|Escape');
        taken = func ? func(new KeyboardEvent('keydown', { key: 'Escape' })) === false : false;
      });
      return taken;
    },
    press: (key, mod = false) => {
      const event = new KeyboardEvent('keydown', { key, ctrlKey: mod, bubbles: true, cancelable: true });
      Object.defineProperty(event, 'target', { value: host.querySelector('.asi-book-spread') ?? host });
      let taken = false;
      act(() => {
        taken = bound.get(`${mod ? 'Mod' : ''}|${key.toLowerCase()}`)?.(event) === false;
      });
      return taken;
    },
    unmount: async () => {
      act(() => {
        root.unmount();
        buttons.unmount();
      });
      layer.remove();
      await sessions.dispose();
    },
  };
}
