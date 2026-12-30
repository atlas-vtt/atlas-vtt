// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CUT } from '../../src/cutOut/cutChoice';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import { ComingEdits } from '../../src/scanJob/book/comingEdits';
import { draftReducer, type DraftAction } from '../../src/scanJob/book/draftReducer';
import { Figures } from '../../src/tokens/Figures';
import { CutLayer } from '../../src/ui/cut/TouchUpLayer';
import { TouchUpBar } from '../../src/ui/cut/TouchUpBar';
import { createCutStage, doneTouching, touch } from '../../src/ui/cut/cutStage';
import { PanelProvider } from '../../src/ui/panel/PanelContext';
import { ScanKeys } from '../../src/ui/read/scanKeys';
import { ArtSources } from '../../src/ui/scan/book/artSources';
import { BookViewProvider } from '../../src/ui/scan/book/BookContext';
import { initialViewer, viewerReducer } from '../../src/ui/scan/book/viewerState';
import { WordCache } from '../../src/ui/scan/book/wordCache';
import { ToolHosts, ToolHostsProvider } from '../../src/ui/tools/toolHosts';
import { bookPdf } from '../scanJob/scanFixtures';
import { panelOf } from '../support/panelStandIn';
import { sessionStandIn } from '../support/sessionStandIn';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

let root: Root | null = null;

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

const rectOf = (left: number, top: number, width: number, height: number): DOMRect =>
  ({ left, top, right: left + width, bottom: top + height, x: left, y: top, width, height, toJSON: () => ({}) }) as DOMRect;

describe('touching up one figure straight after another', () => {
  it('goes up to the next on the same page, with none of the first\'s outline, and Done leads back to how the pages stood', async () => {
    vi.stubGlobal('ResizeObserver', class { observe(): void {} unobserve(): void {} disconnect(): void {} });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);

    const t1Outline = 'M10 10L60 10L60 60L10 60Z';
    const figures = new Figures(async (crop) => {
      if (crop.page === 0 && crop.rect[0] === 10 && !(crop.cut?.marks?.length)) {
        return {
          bitmap: { width: 50, height: 50, bitmap: { width: 50, height: 50, close: () => undefined } as unknown as ImageBitmap, rgba: null },
          area: [0, 0, 100, 100],
          outline: t1Outline,
        };
      }
      return null;
    });

    const initial = draftOf(bookPdf('tu-sha', 'Bestiary.pdf', 4), [], { templateId: null, createMode: 'new', folder: 'Bestiary' });
    const draft = {
      ...initial,
      tokens: [
        { id: 't1', name: 'Top Creature', crop: { page: 0, rect: [10, 10, 60, 60] as [number, number, number, number], cut: CUT } },
        { id: 't2', name: 'Bottom Creature', crop: { page: 0, rect: [400, 600, 450, 650] as [number, number, number, number], cut: CUT } },
      ],
    };

    const { session, state: workStore } = sessionStandIn({
      document: { info: { pageCount: 4 }, pageSize: () => ({ width: 600, height: 800 }), cachedPageImage: () => null, pageImage: () => new Promise(() => undefined) },
      figures,
      atlas: { subscribe: () => () => undefined, getSnapshot: () => null },
    }, {
      state: { draft },
      extraction: {
        book: {
          busy: false,
          coming: new ComingEdits(),
          edit: (action: DraftAction) => workStore.setState((s) => ({ draft: s.draft ? draftReducer(s.draft, action) : null })),
        },
      },
    });

    const zoomBack1 = vi.fn();
    const showBox = vi.fn(() => zoomBack1);
    const stage = createCutStage();
    const art = new ArtSources({ vaultSrc: () => null, cropPicture: () => new Promise(() => undefined) });
    const keys = new ScanKeys();
    const words = new WordCache(async () => []);

    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.classList.contains('asi-book-spread')) return rectOf(0, 0, 800, 600);
      if (this.classList.contains('asi-cut-touch__square')) return rectOf(10, 10, 40, 40);
      return rectOf(0, 0, 300, 400);
    });

    function Harness(): React.JSX.Element {
      const [viewer, dispatch] = React.useReducer(viewerReducer, undefined, () => viewerReducer(initialViewer(0), { type: 'mode', mode: 'tokens' }));
      const value = React.useMemo(() => ({ viewer, dispatch, drawn: () => undefined, art, keys, words, stage }), [viewer, dispatch]);
      const hosts = React.useMemo(() => {
        const h = new ToolHosts();
        h.mover = { panBy: () => undefined, zoomBy: () => undefined, showBox };
        return h;
      }, []);
      return React.createElement(PanelProvider, {
        value: panelOf(session),
        children: React.createElement(ToolHostsProvider, {
          value: hosts,
          children: React.createElement(BookViewProvider, {
            value,
            children: React.createElement('div', { className: 'asi-scan' },
              React.createElement('div', { className: 'asi-book-spread' },
                React.createElement(TouchUpBar),
                React.createElement('div', { className: 'asi-book-page' },
                  React.createElement(CutLayer, { page: viewer.page, size: { width: 600, height: 800 } }),
                ),
              ),
            ),
          }),
        }),
      });
    }

    const host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    act(() => root?.render(React.createElement(Harness)));

    await act(async () => {
      touch(stage, { kind: 'token', id: 't1' });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(showBox).toHaveBeenCalledTimes(1);
    expect(host.querySelector('.asi-cut-lines path')?.getAttribute('d')).toBe(t1Outline);

    act(() => touch(stage, { kind: 'token', id: 't2' }));
    // Of a square without a figure the close-up takes the square, once it knows of none.
    await vi.waitFor(async () => {
      await act(() => new Promise((done) => setTimeout(done, 10)));
      expect(showBox).toHaveBeenCalledTimes(2);
    }, { timeout: 4000 });
    expect(host.querySelector('.asi-cut-lines path')).toBeNull();
    act(() => doneTouching(stage));
    expect(zoomBack1).toHaveBeenCalledTimes(1);

    figures.dispose();
  });
});
