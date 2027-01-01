import { standInCanvas } from '../support/letterCanvas';
import '../support/obsidianDom';
import React, { act, useReducer } from 'react';
import type { App } from 'obsidian';
import { createRoot } from 'react-dom/client';
import { vi } from 'vitest';
import type { Atlas } from '../../src/atlas/atlas';
import type { StatblockSheetProps, TokenLibrary } from '../../src/atlas/atlasLibrary';
import type { Rect } from '../../src/geometry/rect';
import type { ImporterSettings } from '../../src/plugin/importerSettings';
import { draftOf, type BookDraft, type DraftStatblock } from '../../src/scanJob/book/bookDraft';
import type { BoxReading, TextStatblockReader } from '../../src/scanJob/reading/statblockReader';
import type { LayerLine } from '../../src/scan/scanTypes';
import type { Extraction } from '../../src/extract/Extraction';
import type { BookTeaching } from '../../src/teach/bookTeaching';
import { PanelProvider } from '../../src/ui/panel/PanelContext';
import { PagesProvider } from '../../src/ui/read/PagesContext';
import { viewOf, viewSlots } from '../../src/read/spreads';
import { listenScanKeys, ScanKeys } from '../../src/ui/read/scanKeys';
import { ExtractView } from '../../src/ui/scan/ExtractView';
import { initialViewer, viewerReducer, type ViewerAction, type ViewerState } from '../../src/ui/scan/book/viewerState';
import type { TeachReply } from '../../src/worker/protocol';
import { makeJob, type MadeJob } from '../scanJob/scanJobFixtures';
import { bookPdf } from '../scanJob/scanFixtures';
import { LateAnswers } from '../support/lateAnswers';
import { panelOf } from '../support/panelStandIn';
import { unloadAfterTest } from '../support/unloadAfterTest';
import { around, linesOn, PRINTED, SHA, taught } from './taughtBook';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

/**
 * The statblock screen as the plugin shows it: `ExtractView` with its bar, spread, strip and dialogs, on the real
 * extraction, its teaching, its history, its import into a vault in memory, and the book's keys heard as a panel hears
 * them. Stand-ins are the PDF's worker, whose answers come later than what the user does next and can be held
 * (`LateAnswers`), the reading of a book (`taughtBook`), and Atlas's sheet, which writes the statblock's name.
 */

const PAGE = { width: 600, height: 800 };
const PAGES = 10;
/** Every element's box on screen: a page at half its size. */
const SHOWN = { width: 300, height: 400 };

export interface TaughtScreenOptions {
  /** The page the book is open at. */
  readonly page?: number;
  /** The creatures the user has drawn a box around, as printed, when the test begins. */
  readonly drawn?: readonly (keyof typeof PRINTED)[];
  /** One reading of the book through what it was taught. */
  readonly reading?: (teaching: BookTeaching) => TeachReply;
  /** A scanned book, which is not taught: what a box drawn on it reads as. */
  readonly scanned?: (page: number, rect: Rect) => BoxReading;
  /** A scanned book whose pages were recognised, which is taught over what the scan reader read. */
  readonly recognised?: true;
  /** Parts of Atlas beside its sheet. */
  readonly atlas?: Partial<Atlas>;
  readonly library?: { readonly tokens: TokenLibrary; readonly collectionId: string };
  readonly templateId?: string | null;
  /** The book itself, in place of `reading` and `templateId`. */
  readonly book?: ScreenBook;
}

/** A book to open the screen on: its draft, a step of its teaching, and the lines of its pages. */
export interface ScreenBook {
  readonly draft: BookDraft;
  readonly teach: TextStatblockReader['teach'];
  readonly lines?: (page: number) => readonly LayerLine[];
}

export interface TaughtScreen {
  readonly host: HTMLElement;
  readonly extraction: Extraction;
  /** The vault its imports write to. */
  readonly vault: MadeJob['vault'];
  readonly books: MadeJob['books'];
  readonly draft: () => BookDraft;
  readonly viewer: () => ViewerState;
  /** The statblock whose name is `name`, the only one so called. */
  readonly named: (name: string) => DraftStatblock;
  /** The name Atlas's sheet shows; `null` while none is drawn. */
  readonly sheet: () => string | null;
  /** The line over the spread; `null` where it says nothing. */
  readonly line: () => string | null;
  /** The user opens statblock `name` in the strip. */
  readonly open: (name: string) => Promise<void>;
  /** Ends an edit of values in Atlas's sheet, as the user would. */
  readonly edit: (values: Record<string, unknown>) => Promise<void>;
  readonly button: (name: string) => HTMLButtonElement;
  readonly press: (target: Element | null | undefined) => Promise<void>;
  /** Runs `change`, a change of the extraction made beside the screen, and waits until the screen has followed it. */
  readonly change: (change: () => unknown) => Promise<void>;
  /** The pointer passes over `target`. */
  readonly over: (target: Element | null | undefined) => void;
  /** A drag on `page` around `rect`, in points of the page; `shift`: held as it begins. */
  readonly drag: (page: number, rect: Rect, shift?: boolean) => Promise<void>;
  /** The frames of statblock `id` on the pages in view. */
  readonly frame: (id: string) => HTMLElement | null;
  /** Draws an edge of a statblock's frame, `n`, `e`, `s` or `w`, held at one point of the page and let go at another. */
  readonly pull: (id: string, edge: string, from: readonly [number, number], to: readonly [number, number]) => Promise<void>;
  /** A key pressed on the book, heard as its panel hears it; whether the book used it. */
  readonly key: (key: string, modifiers?: { readonly ctrl?: boolean; readonly shift?: boolean }) => Promise<boolean>;
  /** The book's keys, as Obsidian asks them before the page hears a key. */
  readonly keys: ScanKeys;
  /** The book's worker answers nothing until the function returned is called: `teach`, a reading; `words`, the words of a page. */
  readonly hold: (work: 'teach' | 'words') => () => Promise<void>;
}

/** What jsdom has not, and the sizes a layout would give. */
function standInLayout(): void {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, right: SHOWN.width, bottom: SHOWN.height, x: 0, y: 0, ...SHOWN, toJSON: () => ({}) });
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(2 * SHOWN.width + 60);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(SHOWN.height);
  Object.defineProperty(HTMLElement.prototype, 'win', { configurable: true, get: () => window });
  Object.defineProperty(HTMLElement.prototype, 'setPointerCapture', { configurable: true, value: () => undefined });
}

export async function taughtScreen({ page = 1, drawn = [], reading = taught, scanned, recognised, atlas: parts = {}, library, templateId = null, book }: TaughtScreenOptions = {}): Promise<TaughtScreen> {
  if (library) standInCanvas();
  const initial = { ...(book?.draft ?? draftOf(bookPdf(SHA, 'Bestiary.pdf', PAGES), [], { templateId, createMode: 'with', folder: 'Bestiary' })), collectionId: library?.collectionId ?? null };
  const worker = { teach: new LateAnswers(), words: new LateAnswers() };
  let last: StatblockSheetProps | null = null;
  const draw = (element: HTMLElement, props: StatblockSheetProps): void => {
    last = props;
    element.textContent = String(props.values.name ?? '');
  };
  const atlas: Atlas = {
    systems: null, tokens: library?.tokens ?? null, books: null, assetManager: null, views: null, playerView: null, libraryMaps: null, dice: null, ...parts,
    sheet: (element, props) => {
      draw(element, props);
      return { update: (next) => draw(element, next), destroy: () => element.replaceChildren() };
    },
  };
  const step: TextStatblockReader['teach'] = book?.teach ?? ((_pages, teaching) => Promise.resolve(reading(teaching)));
  const answers = scanned
    ? { box: (at: number, rect: Rect) => worker.teach.give(() => scanned(at, rect)) }
    : { [recognised ? 'recognise' : 'teach']: async (...asked: Parameters<typeof step>) => await worker.teach.give(() => step(...asked)) };
  const { job, vault, books } = makeJob([], PAGES, { draft: initial, sha256: SHA, atlas, ...answers });
  Reflect.set(job.document, 'pageSize', () => PAGE);
  // No page is ever drawn: jsdom has no canvas to draw it on.
  Reflect.set(job.document, 'pageImage', () => new Promise(() => undefined));
  Reflect.set(job.document, 'pageText', (at: number) => worker.words.give(() => (book ? book.lines?.(at) ?? [] : linesOn(at))));
  const extraction = job.extract();
  if (extraction.recognition) Reflect.set(extraction.recognition, 'lines', linesOn);
  // The stand-in document is one of scanned pages, whose screen would ask first whether to read it.
  extraction.goOn();
  const keys = new ScanKeys();
  let viewer = initialViewer(page, 'spread');
  let turn: React.Dispatch<ViewerAction> = () => undefined;
  function Book(): React.JSX.Element {
    const [state, dispatch] = useReducer(viewerReducer, viewer);
    viewer = state;
    turn = dispatch;
    return React.createElement(PagesProvider, { value: { viewer: state, dispatch }, children: React.createElement(ExtractView, { viewer: state, dispatch }) });
  }
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  standInLayout();
  const stopKeys = listenScanKeys(host, keys);
  unloadAfterTest(() => {
    root.unmount();
    host.remove();
    stopKeys();
    job.dispose();
    vi.restoreAllMocks();
    Reflect.deleteProperty(HTMLElement.prototype, 'win');
  });
  /** Whatever the last act started has ended, but for what the test holds: the book is read again, the words are looked up, an import is written. */
  const rest = async (): Promise<void> => {
    const under = (): boolean => worker.teach.coming || worker.words.coming || extraction.book.busy || ((extraction.teacher?.busy ?? false) && !worker.teach.waiting);
    await act(async () => {
      for (let idle = 0; idle < 2; idle = under() ? 0 : idle + 1) await new Promise((resolve) => { setTimeout(resolve); });
    });
  };
  const settings = { setPageLayout: () => undefined, subscribe: () => () => undefined, getSnapshot: () => SETTINGS } as unknown as ImporterSettings;
  Reflect.set(vault.app.vault, 'getFileByPath', () => null);
  await act(async () => {
    root.render(React.createElement(PanelProvider, { value: panelOf(job, { keys, app: vault.app as unknown as App, settings }), children: React.createElement(Book) }));
    await vi.waitFor(() => {
      if (!extraction.store.getState().template) throw new Error('The templates are not read.');
    });
  });
  await rest();
  const draft = (): BookDraft => extraction.store.getState().draft ?? initial;
  // jsdom has no PointerEvent: React hears its pointer events by their names.
  const pointer = (target: Element, type: string, x: number, y: number, shiftKey = false): void => act(() => { target.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0, clientX: x / 2, clientY: y / 2, shiftKey })); });
  const change = async (run: () => unknown): Promise<void> => {
    act(() => { run(); });
    await rest();
  };
  if (drawn.length > 0) await change(() => {
    for (const { page: at, rect } of drawn.map((each) => PRINTED[each])) extraction.frames.box({ page: at, rect: around(rect) });
    turn({ type: 'wentBack', id: null });
  });
  const frame = (id: string): HTMLElement | null => {
    const name = draft().statblocks.find((each) => each.id === id)?.fields.name;
    return [...host.querySelectorAll<HTMLElement>('.asi-book-box')].find((each) => each.querySelector('.asi-book-box__pick')?.getAttribute('aria-label') === name) ?? null;
  };
  return {
    host,
    extraction,
    vault,
    books,
    draft,
    viewer: () => viewer,
    named: (name) => {
      const all = draft().statblocks.filter((statblock) => statblock.fields.name === name);
      if (all.length !== 1 || !all[0]) throw new Error(`${all.length} statblocks are called ${name}: ${JSON.stringify(draft().statblocks.map((each) => [each.id, each.fields.name, each.page, each.rect]))}`);
      return all[0];
    },
    sheet: () => host.querySelector('.asi-book-sheet')?.textContent ?? null,
    line: () => host.querySelector('.asi-book-status')?.textContent ?? null,
    open: (name) => change(() => turn({ type: 'open', id: draft().statblocks.find((statblock) => statblock.fields.name === name)?.id ?? '' })),
    edit: (values) => change(() => last?.onChange({ ...last.values, ...values })),
    button: (name) => {
      const button = [...document.querySelectorAll('button')].find((each) => each.textContent === name || each.getAttribute('aria-label') === name);
      if (!button) throw new Error(`No button ${name} among ${[...document.querySelectorAll('button')].map((each) => each.textContent || each.getAttribute('aria-label')).join(', ')}.`);
      return button;
    },
    press: (target) => change(() => (target as HTMLElement | null | undefined)?.click()),
    change,
    over: (target) => act(() => { target?.dispatchEvent(new MouseEvent('pointerover', { bubbles: true })); }),
    drag: async (at, [x0, y0, x1, y1], shift = false) => {
      // A first page alone stands on the right.
      const side = viewSlots(viewOf(viewer.page, viewer), PAGES, viewer).indexOf(at);
      const sheet = side < 0 ? null : host.querySelector(`.asi-book-slot[data-side="${side === 0 ? 'left' : 'right'}"] .asi-book-page`);
      if (!sheet) throw new Error(`Page ${at} is not in view.`);
      pointer(sheet, 'pointerdown', x0, y0, shift);
      pointer(sheet, 'pointermove', x1, y1, shift);
      pointer(sheet, 'pointerup', x1, y1, shift);
      await rest();
    },
    frame,
    pull: async (id, edge, from, to) => {
      const grip = frame(id)?.querySelector(`[data-edge="${edge}"]`);
      if (!grip) throw new Error(`The frame has no edge ${edge} to hold.`);
      pointer(grip, 'pointerdown', ...from);
      pointer(grip, 'pointermove', ...to);
      pointer(grip, 'pointerup', ...to);
      await rest();
    },
    key: async (key, { ctrl = false, shift = false } = {}) => {
      const event = new KeyboardEvent('keydown', { key, ctrlKey: ctrl, shiftKey: shift, bubbles: true, cancelable: true });
      const at = host.contains(document.activeElement) ? document.activeElement : host.querySelector('.asi-book-spread');
      act(() => { (at ?? host).dispatchEvent(event); });
      await rest();
      return event.defaultPrevented;
    },
    keys,
    hold: (work) => {
      const release = worker[work].hold();
      return () => change(release);
    },
  };
}

/** Draws a box around `creature`, as printed; a book with none drawn yet has its tool in hand from the start. */
export async function boxed(screen: TaughtScreen, creature: keyof typeof PRINTED, rect: Rect = around(PRINTED[creature].rect)): Promise<void> {
  if (screen.viewer().tool.kind !== 'box') await screen.press(screen.button('Add statblock'));
  await screen.drag(PRINTED[creature].page, rect);
}

/** Picks `creature`, whose hit points the reading is unsure of, and points at them on the page. */
export async function pointedAtHitPoints(screen: TaughtScreen, creature: keyof typeof PRINTED): Promise<void> {
  const { name, page, rect: [x, y], hp } = PRINTED[creature];
  await screen.press(screen.frame(screen.named(name).id)?.querySelector('.asi-book-box__pick'));
  await screen.press(screen.button('Point on page'));
  const from = x + 4 + 5 * 'Hit Points '.length;
  await screen.drag(page, [from, y + 19, from + 5 * `${hp}`.length, y + 27]);
}

const SETTINGS = { stripWidth: 360 };
