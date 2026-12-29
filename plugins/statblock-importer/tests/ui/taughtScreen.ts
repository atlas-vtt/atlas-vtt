import React, { act, useReducer } from 'react';
import type { App } from 'obsidian';
import { createRoot } from 'react-dom/client';
import { vi } from 'vitest';
import type { Atlas } from '../../src/atlas/atlas';
import type { StatblockSheetProps } from '../../src/atlas/atlasLibrary';
import { overlapArea, rectArea, type Rect } from '../../src/geometry/rect';
import type { ImporterSettings } from '../../src/plugin/importerSettings';
import { draftOf, type BookDraft, type DraftStatblock } from '../../src/scanJob/book/bookDraft';
import type { TextStatblockReader } from '../../src/scanJob/reading/statblockReader';
import type { LayerLine } from '../../src/scan/scanTypes';
import type { ReadStatblock, StatblockFields } from '../../src/scanJob/scanJobTypes';
import type { Extraction } from '../../src/extract/Extraction';
import type { BookTeaching } from '../../src/teach/bookTeaching';
import type { BoxedStatblock, Candidate } from '../../src/textReader/teach/boxes/boxTypes';
import { PanelProvider, usePageCount } from '../../src/ui/panel/PanelContext';
import { PagesProvider } from '../../src/ui/read/PagesContext';
import { shownPages } from '../../src/ui/read/pageView';
import { ScanKeys } from '../../src/ui/read/scanKeys';
import { BookBar } from '../../src/ui/scan/book/BookBar';
import { BookViewProvider } from '../../src/ui/scan/book/BookContext';
import { PageView } from '../../src/ui/scan/book/PageView';
import { StatusLine } from '../../src/ui/scan/book/StatusLine';
import { Strip } from '../../src/ui/scan/book/Strip';
import { useBookViewValue } from '../../src/ui/scan/book/useBookViewValue';
import { useTeaching } from '../../src/ui/scan/book/useTeaching';
import { useUndoKeys } from '../../src/ui/scan/book/useUndoKeys';
import { initialViewer, viewerReducer, type ViewerState } from '../../src/ui/scan/book/viewerState';
import type { TeachReply } from '../../src/worker/protocol';
import { makeJob } from '../scanJob/scanJobFixtures';
import { bookPdf } from '../scanJob/scanFixtures';
import { panelOf } from '../support/panelStandIn';
import { unloadAfterTest } from '../support/unloadAfterTest';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

/**
 * The statblock screen of a book no layout is known for, on the real extraction, its teaching, its history and its
 * viewer: pages, bar and strip, with Atlas's sheet as a stand-in that writes the statblock's name. The reading is a
 * stand-in that behaves as the learner does on such a book: untouched it finds pieces that run from the end of one
 * creature into the next, a box gives the creature printed there, and beside it comes a second record on the same
 * ground, framed otherwise and read poorer; it asks about a creature on a far page.
 */

export const SHA = 'd'.repeat(64);
/** Pages are 600 by 800 points, shown at half that. */
const PAGE = { width: 600, height: 800 };
const SHOWN = { width: 300, height: 400 };

interface Printed {
  readonly name: string;
  readonly page: number;
  readonly rect: Rect;
  readonly hp: number;
}

/** What the book prints: a wyrmling over a dragon on page 1, an owl beside them, a worm that starts on page 2 and a moth far on. */
export const PRINTED = {
  wyrmling: { name: 'Mire Wyrmling', page: 1, rect: [40, 40, 280, 400], hp: 51 },
  dragon: { name: 'Mire Dragon', page: 1, rect: [40, 420, 280, 760], hp: 136 },
  owl: { name: 'Gloom Owl', page: 1, rect: [320, 40, 560, 360], hp: 22 },
  worm: { name: 'Tunnel Worm', page: 2, rect: [320, 600, 560, 760], hp: 255 },
  moth: { name: 'Lamp Moth', page: 6, rect: [40, 40, 280, 300], hp: 3 },
} as const satisfies Record<string, Printed>;

/** The pieces the reading finds untouched: from the middle of the wyrmling into the dragon, and the owl's lower half. */
const PIECES: readonly Printed[] = [
  { name: 'Actions', page: 1, rect: [40, 260, 280, 700], hp: 136 },
  { name: 'Reactions', page: 1, rect: [320, 200, 560, 360], hp: 22 },
];

const MOTH: Candidate = { parts: [{ page: PRINTED.moth.page, rect: PRINTED.moth.rect }], certainty: 0.5 };

function read(id: string, { parts }: BoxedStatblock, fields: StatblockFields): ReadStatblock {
  const [first, ...rest] = parts;
  if (!first) throw new Error('A statblock stands somewhere.');
  const further = rest.map(({ page, rect }) => ({ page, rect }));
  return { id, page: first.page, rect: first.rect, ...(further.length > 0 ? { furtherParts: further } : {}), fields, doubts: [] };
}

/** The creature printed where a box is drawn, by the ground they share. */
function printedIn({ parts }: BoxedStatblock): Printed | null {
  const [first] = parts;
  const shared = (each: Printed): number => (first && each.page === first.page ? overlapArea(first.rect, each.rect) / rectArea(each.rect) : 0);
  const best = Object.values(PRINTED).reduce<Printed | null>((most, each) => (shared(each) > (most ? shared(most) : 0) ? each : most), null);
  return best && shared(best) > 0.2 ? best : null;
}

/** One step of teaching. Every fix of hit points by typing carries to every statblock but the one it was made on, as a rule for the book would. */
function teach(_pages: unknown, teaching: BookTeaching): Promise<TeachReply> {
  const boxes = teaching.boxes.map((box) => ({ box, printed: printedIn(box) }));
  const refused = teaching.answers.some((answer) => answer.verdict === 'no');
  const typed = (teaching.fixes ?? []).findLast((fix) => fix.key === 'hp' && fix.value.kind === 'typed');
  const hp = (own: number, frame: BoxedStatblock): number => {
    const on = typed?.statblock.parts[0];
    const [first] = frame.parts;
    if (!typed || typed.value.kind !== 'typed') return own;
    return on && first && on.page === first.page && on.rect.join() === first.rect.join() ? Number(typed.value.text) : own + 1000;
  };
  const taken = new Set(boxes.map((each) => each.printed));
  const found: { frame: BoxedStatblock; fields: StatblockFields }[] = [
    ...boxes.map(({ box, printed }) => ({ frame: box, fields: printed ? { name: printed.name, hp: hp(printed.hp, box), traits: 'whole', ...(box.parts.length > 1 ? { more: box.parts.length } : {}) } : {} })),
    // The learner's second record of a boxed creature: a little lower, and without its traits.
    ...boxes.flatMap(({ printed }) => (printed ? [{ frame: { parts: [{ page: printed.page, rect: [printed.rect[0], printed.rect[1] + 0.4 * (printed.rect[3] - printed.rect[1]), printed.rect[2], printed.rect[3] + 20] as const }] }, fields: { name: printed.name, hp: printed.hp } }] : [])),
    // Once one is boxed the others set like it are found by their names, and the pieces are no more.
    ...(boxes.length > 0 ? Object.values(PRINTED).filter((each) => !taken.has(each) && !(refused && each === PRINTED.moth)).map((each) => ({ frame: { parts: [each] }, fields: { name: each.name, hp: hp(each.hp, { parts: [each] }), traits: 'whole' } })) : PIECES.map((each) => ({ frame: { parts: [each] }, fields: { name: each.name, hp: hp(each.hp, { parts: [each] }) } }))),
  ];
  const statblocks = found.map(({ frame, fields }, at) => read(`statblock-${at}`, { parts: frame.parts.map(({ page, rect }) => ({ page, rect })) }, fields));
  const asks = boxes.length > 0 && !teaching.answers.length;
  const fixes = (teaching.fixes ?? []).map((_fix, at) => ({ fix: at, reach: 'kind' as const, contradicts: [] }));
  return Promise.resolve({ learning: { candidates: found.map(({ frame }) => ({ ...frame, certainty: 1 })), next: asks ? MOTH : null, settled: !asks }, fixes, values: { check: null, toCheck: 0, unsure: [] }, read: { template: null, statblocks }, skipped: [] });
}

export interface TaughtScreen {
  readonly host: HTMLElement;
  readonly extraction: Extraction;
  readonly draft: () => BookDraft;
  readonly viewer: () => ViewerState;
  /** The statblock whose name is `name`, the only one so called. */
  readonly named: (name: string) => DraftStatblock;
  /** The name Atlas's sheet shows; `null` while none is drawn. */
  readonly sheet: () => string | null;
  /** Ends an edit of values in Atlas's sheet, as the user would. */
  readonly edit: (values: Record<string, unknown>) => Promise<void>;
  readonly button: (name: string) => HTMLButtonElement;
  readonly press: (target: Element | null | undefined) => Promise<void>;
  /** Runs `change`, a change of the extraction made beside the screen, and waits until the screen has followed it. */
  readonly change: (change: () => void) => Promise<void>;
  /** The pointer passes over `target`. */
  readonly over: (target: Element | null | undefined) => void;
  /** A drag on `page` around `rect`, in points of the page; `shift`: held as it begins. */
  readonly drag: (page: number, rect: Rect, shift?: boolean) => Promise<void>;
  /** The frames of statblock `id` on the pages in view. */
  readonly frame: (id: string) => HTMLElement | null;
  /** A key pressed on the book; whether the book used it. */
  readonly key: (key: string, modifiers?: { readonly ctrl?: boolean; readonly shift?: boolean }) => Promise<boolean>;
}

/** A book to open the screen on: its draft, a step of its teaching, and the lines of its pages. */
export interface ScreenBook {
  readonly draft: BookDraft;
  readonly teach: TextStatblockReader['teach'];
  readonly lines?: (page: number) => readonly LayerLine[];
}

/** The book no layout is known for, as above. */
function piecesBook(): ScreenBook {
  return { teach, draft: draftOf(bookPdf(SHA, 'Bestiary.pdf', 10), PIECES.map((piece, at) => read(`statblock-${at}`, { parts: [{ page: piece.page, rect: piece.rect }] }, { name: piece.name, hp: piece.hp })), { templateId: null, createMode: 'with', folder: 'Bestiary' }) };
}

export async function taughtScreen(page = 1, { draft: initial, teach: step, lines }: ScreenBook = piecesBook()): Promise<TaughtScreen> {
  let last: StatblockSheetProps | null = null;
  const draw = (element: HTMLElement, props: StatblockSheetProps): void => {
    last = props;
    element.textContent = String(props.values.name ?? '');
  };
  const atlas: Atlas = {
    systems: null, tokens: null, books: null, assetManager: null, views: null, playerView: null, libraryMaps: null, dice: null,
    sheet: (element, props) => {
      draw(element, props);
      return { update: (next) => draw(element, next), destroy: () => element.replaceChildren() };
    },
  };
  const { job } = makeJob([], 10, { draft: initial, sha256: SHA, teach: step, atlas });
  if (lines) Reflect.set(job.document, 'pageText', (at: number) => Promise.resolve(lines(at)));
  Reflect.set(job.document, 'pageSize', () => PAGE);
  const extraction = job.extract();
  const keys = new ScanKeys();
  let viewer = initialViewer(page, 'spread');
  function Book(): React.JSX.Element {
    const [state, dispatch] = useReducer(viewerReducer, viewer);
    viewer = state;
    const value = useBookViewValue(state, dispatch);
    useTeaching();
    useUndoKeys(state, dispatch, keys);
    const pages = shownPages(state, usePageCount()).map((each) => React.createElement(PageView, { key: each, page: each, ...SHOWN, scale: 1, base: 1, onEmptyPress: () => undefined }));
    const bar = React.createElement(BookBar, { onOptions: () => undefined, onSystem: () => undefined, onUndo: () => undefined });
    const book = React.createElement(BookViewProvider, { value, children: [React.cloneElement(bar, { key: 'bar' }), ...pages, React.createElement(StatusLine, { key: 'line', viewer: state }), React.createElement(Strip, { key: 'strip' })] });
    return React.createElement(PagesProvider, { value: { viewer: state, dispatch }, children: book });
  }
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, right: SHOWN.width, bottom: SHOWN.height, x: 0, y: 0, ...SHOWN, toJSON: () => ({}) });
  Object.defineProperty(HTMLElement.prototype, 'setPointerCapture', { configurable: true, value: () => undefined });
  unloadAfterTest(() => {
    root.unmount();
    host.remove();
    vi.restoreAllMocks();
  });
  /** Whatever the last act started has ended: the book is read again, the words are looked up. */
  const rest = async (): Promise<void> => {
    await act(async () => {
      for (let turn = 0; turn < 20; turn++) await Promise.resolve();
      await vi.waitFor(() => {
        if (extraction.teacher?.busy) throw new Error('The book is still read again.');
      });
    });
  };
  await act(async () => {
    root.render(React.createElement(PanelProvider, { value: panelOf(job, { keys, app: { vault: { getFileByPath: () => null } } as unknown as App, settings: { setPageLayout: () => undefined } as unknown as ImporterSettings }), children: React.createElement(Book) }));
    await extraction.book.readVault();
  });
  await vi.waitFor(() => {
    if (!extraction.store.getState().template) throw new Error('The templates are not read.');
  });
  await rest();
  const draft = (): BookDraft => extraction.store.getState().draft ?? initial;
  // jsdom has no PointerEvent: React hears its pointer events by their names.
  const pointer = (target: Element, type: string, x: number, y: number, shiftKey = false): void => act(() => { target.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0, clientX: x / 2, clientY: y / 2, shiftKey })); });
  return {
    host,
    extraction,
    draft,
    viewer: () => viewer,
    named: (name) => {
      const all = draft().statblocks.filter((statblock) => statblock.fields.name === name);
      if (all.length !== 1 || !all[0]) throw new Error(`${all.length} statblocks are called ${name}: ${JSON.stringify(draft().statblocks.map((each) => [each.id, each.fields.name, each.page, each.rect]))}`);
      return all[0];
    },
    sheet: () => host.querySelector('.asi-book-sheet')?.textContent ?? null,
    edit: async (values) => {
      act(() => last?.onChange({ ...last.values, ...values }));
      await rest();
    },
    button: (name) => {
      const found = [...host.querySelectorAll('button')].find((each) => each.textContent === name || each.getAttribute('aria-label') === name);
      if (!found) throw new Error(`No button ${name}.`);
      return found;
    },
    press: async (target) => {
      act(() => (target as HTMLElement | null | undefined)?.click());
      await rest();
    },
    change: async (change) => {
      act(change);
      await rest();
    },
    over: (target) => act(() => { target?.dispatchEvent(new MouseEvent('pointerover', { bubbles: true })); }),
    drag: async (at, [x0, y0, x1, y1], shift = false) => {
      const sheet = host.querySelectorAll('.asi-book-page')[shownPages(viewer, 10).indexOf(at)];
      if (!sheet) throw new Error(`Page ${at} is not in view.`);
      pointer(sheet, 'pointerdown', x0, y0, shift);
      pointer(sheet, 'pointermove', x1, y1, shift);
      pointer(sheet, 'pointerup', x1, y1, shift);
      await rest();
    },
    frame: (id) => {
      const name = draft().statblocks.find((each) => each.id === id)?.fields.name;
      return [...host.querySelectorAll<HTMLElement>('.asi-book-box')].find((each) => each.querySelector('.asi-book-box__pick')?.getAttribute('aria-label') === name) ?? null;
    },
    key: async (key, { ctrl = false, shift = false } = {}) => {
      const event = new KeyboardEvent('keydown', { key, ctrlKey: ctrl, shiftKey: shift });
      let used = false;
      act(() => { used = key === 'Escape' ? keys.escape(event) : keys.change(shift ? 1 : -1, event); });
      await rest();
      return used;
    },
  };
}
