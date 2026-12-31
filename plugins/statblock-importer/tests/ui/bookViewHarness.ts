import type { ReaderRecord } from '../../src/read/readerTypes';
import React, { act, useReducer } from 'react';
import { createRoot } from 'react-dom/client';
import { vi } from 'vitest';
import type { Atlas } from '../../src/atlas/atlas';
import type { LayerLine } from '../../src/scan/scanTypes';
import type { BookDraft } from '../../src/scanJob/book/bookDraft';
import { draftReducer, type DraftAction } from '../../src/scanJob/book/draftReducer';
import type { ExtractionState } from '../../src/extract/extractionState';
import { BookFrames } from '../../src/teach/BookFrames';
import { BookHistory } from '../../src/teach/BookHistory';
import type { BookTeacher } from '../../src/teach/BookTeacher';
import { bookTemplate } from '../scanJob/bookSaveSupport';
import { ArtSources } from '../../src/ui/scan/book/artSources';
import { BookViewProvider } from '../../src/ui/scan/book/BookContext';
import { PagesProvider } from '../../src/ui/read/PagesContext';
import { memoryReader } from '../read/readerFixtures';
import { sessionStandIn } from '../support/sessionStandIn';
import { initialViewer, viewerReducer, type ViewerAction, type ViewerState } from '../../src/ui/scan/book/viewerState';
import { PanelProvider, type Panel } from '../../src/ui/panel/PanelContext';
import { panelOf } from '../support/panelStandIn';
import { ScanKeys } from '../../src/ui/read/scanKeys';
import { createCutStage } from '../../src/ui/cut/cutStage';
import { WordCache } from '../../src/ui/scan/book/wordCache';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

export interface BookHarness {
  readonly host: HTMLElement;
  /** The draft as the job holds it now. */
  readonly draft: () => BookDraft;
  /** The viewer's state as the view holds it now. */
  readonly viewer: () => ViewerState;
  /** The book's reader record as it stands now. */
  readonly record: () => ReaderRecord;
  readonly save: ReturnType<typeof vi.fn>;
  readonly edits: DraftAction[];
  /** The user opens statblock `id` in the strip. */
  readonly open: (id: string) => void;
  /** What the pointer or a key beside what is shown has the view do. */
  readonly dispatch: (action: ViewerAction) => void;
  /** An edit made beside what is shown, as a square drawn on a page is. */
  readonly edit: (action: DraftAction) => void;
  readonly click: (element: Element | null | undefined) => void;
  /** Sets the extraction's state, as the Reading, the Draft or teaching would. */
  readonly set: (state: Partial<ExtractionState>) => void;
  readonly unmount: () => void;
}

/**
 * A part of the book view on a job whose book is `draft`, open at `page`: edits go through
 * the draft's own reducer, the viewer through its own, and a save is only counted. Vault art shows
 * by its path; a page square is never drawn. `extraction` adds parts of the extraction (its teacher), whose frames and
 * way back are its own;
 * `layer` is every page's text layer, which a pointing snaps to.
 */
export function renderInBook(element: React.ReactElement, draft: BookDraft, atlas: Atlas | null = null, scan: Partial<ExtractionState> = {}, page = 0, panel: Partial<Omit<Panel, 'session' | 'keys'>> = {}, extraction: Record<string, unknown> = {}, layer: readonly LayerLine[] = []): BookHarness {
  const art = new ArtSources({ vaultSrc: (path) => `vault:${path}`, cropPicture: () => new Promise<Blob>(() => undefined) });
  const edits: DraftAction[] = [];
  const save = vi.fn(async (): Promise<void> => undefined);
  const edit = (action: DraftAction): void => {
    edits.push(action);
    const before = store.getState().draft;
    if (!before) return;
    const after = draftReducer(before, action);
    if (after !== before) history.drafted(before, after, action);
    store.setState({ draft: after });
  };
  const fields = { fileName: draft.pdf.fileName, source: { kind: 'vault', path: 'book.pdf' }, document: { info: { pageCount: draft.pdf.pageCount }, pageSize: () => ({ width: 600, height: 800 }), cachedPageImage: () => null, pageImage: () => new Promise<never>(() => undefined) }, reader: memoryReader(draft.pdf), system: { chosen: () => undefined, choose: () => undefined }, atlas: { subscribe: () => () => undefined, getSnapshot: () => atlas } };
  const teacher = (extraction.teacher ?? null) as BookTeacher | null;
  const history = new BookHistory({ store: { getState: () => store.getState() }, book: () => ({ edit, readAgain: () => undefined }), teacher: () => null, teaches: () => extraction.teaches === true });
  const frames = new BookFrames({ store: { getState: () => store.getState() }, book: { edit, readBox: async () => undefined }, teacher, teaches: () => extraction.teaches === true, history });
  const { session: job, state: store } = sessionStandIn(fields, { state: { step: 'book', draft, template: bookTemplate(draft), ...scan }, extraction: { book: { edit, save }, teacher: null, teaches: false, history, frames, ...extraction } });
  let viewer = initialViewer(page);
  const keys = new ScanKeys();
  const stage = createCutStage();
  const words = new WordCache(async () => layer);
  let turn: React.Dispatch<ViewerAction> = () => undefined;
  function View(): React.JSX.Element {
    const [state, dispatch] = useReducer(viewerReducer, viewer);
    viewer = state;
    turn = dispatch;
    const book = React.createElement(BookViewProvider, { value: { viewer: state, dispatch, drawn: () => undefined, art, keys, words, stage }, children: element });
    return React.createElement(PagesProvider, { value: { viewer: state, dispatch }, children: book });
  }
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  act(() => root.render(React.createElement(PanelProvider, { value: panelOf(job, { ...panel, keys }), children: React.createElement(View) })));
  return {
    host,
    draft: () => store.getState().draft ?? draft,
    viewer: () => viewer,
    record: () => fields.reader.store.getState(),
    save,
    edits,
    open: (id) => act(() => turn({ type: 'open', id })),
    dispatch: (action) => act(() => turn(action)),
    edit: (action) => act(() => edit(action)),
    click: (target) => act(() => (target as HTMLElement | null)?.click()),
    set: (state) => act(() => store.setState(state)),
    unmount: () => {
      act(() => root.unmount());
      host.remove();
    },
  };
}
