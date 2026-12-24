import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { BookSessions } from '../../src/book/BookSessions';
import type { BookSession } from '../../src/book/BookSession';
import type { PanelHandle } from '../../src/panels/LayerPanel';
import type { Rect } from '../../src/panels/panelGeometry';
import { ImporterSettings } from '../../src/plugin/importerSettings';
import { PlaceInbox } from '../../src/read/placeInbox';
import type { OutlineEntry } from '../../src/source/pdfTypes';
import { BookShell } from '../../src/ui/panel/BookShell';
import { PanelProvider } from '../../src/ui/panel/PanelContext';
import { ScanKeys } from '../../src/ui/read/scanKeys';
import { atlasSource, memoryLastSystem, storeOn, TEXTS } from '../scanJob/scanJobFixtures';
import { atlasWith, memoryAdapter, memoryApp } from '../scanJob/scanFixtures';
import { stage, type Stage } from './flightStage';
import { panelOf } from './panelStandIn';
import { pageWorkers } from './toolBook';

/** A book of the importer's sessions, which a panel of the real layer shows in its real shell once opened. */
export interface LayerBook {
  readonly job: BookSession;
  /** Opens the book's panel at `rect`; its frame and handle once it stands. */
  readonly open: (rect: Rect) => Promise<{ readonly frame: HTMLElement; readonly handle: PanelHandle }>;
}

export interface LayerBooks {
  readonly at: Stage;
  readonly books: readonly LayerBook[];
  readonly dispose: () => Promise<void>;
}

const wait = (ms: number): Promise<void> => act(async () => new Promise((resolve) => setTimeout(resolve, ms)));

/**
 * Books named `names` open in the importer's sessions of a build that makes tokens alone, sharing its settings, each
 * shown in the real panel layer, its frame and its buttons, by the real shell, over page workers that draw each page as
 * a page of a book, whose outline is `outline`.
 */
export async function layerBooks(names: readonly string[], { outline = [] }: { readonly outline?: readonly OutlineEntry[] } = {}): Promise<LayerBooks> {
  const at = stage({ x: 40, y: 60, width: 680, height: 600 }, false);
  const vault = memoryApp();
  const sessions = new BookSessions({
    app: vault.app, workers: await pageWorkers([], [], 0, outline), ...TEXTS, books: storeOn(memoryAdapter()), atlas: atlasSource(atlasWith({}), { app: vault.app }),
    stampOf: () => null, unopened: () => undefined, lastSystem: memoryLastSystem(), extracts: false,
  });
  const settings = new ImporterSettings({ loadData: () => Promise.resolve({ pageTurnAnimation: false, pageTurnSound: false }), saveData: () => Promise.resolve() });
  await settings.load();
  const roots: (() => void)[] = [];
  const books = await Promise.all(names.map(async (name, index): Promise<LayerBook> => {
    const sha = String.fromCharCode(97 + index).repeat(64);
    const job = await sessions.probe(`${name}.pdf`, { kind: 'vault', path: `Books/${name}.pdf` }, () => Promise.resolve(new TextEncoder().encode(sha).buffer as ArrayBuffer), sha);
    if (!job) throw new Error(`${name} did not open.`);
    const open = async (rect: Rect): Promise<{ frame: HTMLElement; handle: PanelHandle }> => {
      let opened: PanelHandle | null = null;
      const handle = at.layer.open({
        key: name, label: () => name, cover: () => null, onClose: () => undefined,
        mount: (into, panel) => {
          opened = panel;
          into.classList.add('asi-importer', 'asi-view');
          const root = createRoot(into);
          const value = panelOf(job, {
            app: vault.app, settings, keys: new ScanKeys(),
            setShape: (shape) => panel.setShape(shape), widen: (by, from) => panel.widen(by, from), canWiden: (by, from) => panel.canWiden(by, from), hold: () => panel.hold(),
          });
          root.render(React.createElement(PanelProvider, { value, children: React.createElement(BookShell, { inbox: new PlaceInbox() }) }));
          const unmount = (): void => root.unmount();
          roots.push(unmount);
          return unmount;
        },
      });
      await wait(900);
      const id = at.layer.store.getSnapshot().panels.find((each) => each.key === name)?.id;
      if (id !== undefined) at.layer.store.dispatch({ type: 'rect', id, rect });
      await wait(400);
      const frame = handle.frame ?? (opened as PanelHandle | null)?.frame ?? null;
      if (!frame) throw new Error(`${name} has no panel.`);
      return { frame, handle };
    };
    return { job, open };
  }));
  return {
    at, books,
    dispose: async () => {
      act(() => {
        for (const unmount of roots.splice(0)) unmount();
      });
      document.body.replaceChildren();
      await act(async () => sessions.dispose());
    },
  };
}
