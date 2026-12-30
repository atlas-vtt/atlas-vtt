// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import { ComingEdits } from '../../src/scanJob/book/comingEdits';
import { draftReducer, type DraftAction } from '../../src/scanJob/book/draftReducer';
import { Figures } from '../../src/tokens/Figures';
import { createCutStage, takenAs } from '../../src/ui/cut/cutStage';
import { useTaking, type TakeAt } from '../../src/ui/cut/useTaking';
import type { ImporterSettings } from '../../src/plugin/importerSettings';
import { PanelProvider } from '../../src/ui/panel/PanelContext';
import { ScanKeys } from '../../src/ui/read/scanKeys';
import { ArtSources } from '../../src/ui/scan/book/artSources';
import { BookViewProvider } from '../../src/ui/scan/book/BookContext';
import { useDrawn } from '../../src/ui/scan/book/useDrawn';
import { initialViewer, viewerReducer } from '../../src/ui/scan/book/viewerState';
import { WordCache } from '../../src/ui/scan/book/wordCache';
import { bookPdf, fiveE } from '../scanJob/scanFixtures';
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

describe('a creature that has its token, clicked to be a statblock\'s art', () => {
  it.each([['made earlier', false], ['just taken', true]])('is the art, its token %s left as it is', async (_, just) => {
    vi.stubGlobal('OffscreenCanvas', class { getContext(): null { return null; } });
    const tokenRect = [100, 100, 220, 220] as const;
    const altRect = [110, 110, 190, 190] as const;
    const initial = draftOf(bookPdf('art-sha', 'Bestiary.pdf', 4), [fiveE(0, 'Goblin')], { templateId: null, createMode: 'new', folder: 'Bestiary' });
    const draft = draftReducer(initial, { type: 'addToken', name: 'Goblin', crop: { page: 0, rect: tokenRect, cut: { at: { x: 160, y: 160 } } } });
    const statblockId = draft.statblocks[0]!.id;
    const tokenId = draft.tokens[0]!.id;

    const figures = new Figures(async (crop) => ({
      bitmap: { width: 50, height: 50, bitmap: { width: 50, height: 50, close: () => undefined } as unknown as ImageBitmap, rgba: null },
      area: [0, 0, 300, 300],
      outline: `M${crop.rect[0]} ${crop.rect[1]}L${crop.rect[2]} ${crop.rect[1]}L${crop.rect[2]} ${crop.rect[3]}L${crop.rect[0]} ${crop.rect[3]}Z`,
    }));
    const frameAt = vi.fn(async (_page: number, _at: { x: number; y: number }, _sig?: AbortSignal, opts?: { turn?: number }) => (opts?.turn ? altRect : tokenRect));

    const { session, state: workStore } = sessionStandIn({
      document: { info: { pageCount: 4 }, pageSize: () => ({ width: 600, height: 800 }), cachedPageImage: () => null, pageImage: () => new Promise(() => undefined) },
      figures,
      frames: { frameAt },
      atlas: { subscribe: () => () => undefined, getSnapshot: () => null },
    }, {
      state: { draft },
      extraction: {
        book: {
          busy: false,
          coming: new ComingEdits(),
          edit: (action: DraftAction) => {
            workStore.setState((s) => ({ draft: s.draft ? draftReducer(s.draft, action) : null }));
          },
        },
      },
    });

    const stage = createCutStage();
    const art = new ArtSources({ vaultSrc: () => null, cropPicture: () => new Promise(() => undefined) });
    const keys = new ScanKeys();
    const words = new WordCache(async () => []);
    let take: TakeAt = () => undefined;

    function Inner(): React.JSX.Element | null {
      take = useTaking(0);
      return null;
    }

    function ViewHarness(): React.JSX.Element {
      const [viewer, dispatch] = React.useReducer(viewerReducer, undefined, () =>
        viewerReducer(initialViewer(0), { type: 'pickArt', statblockId }),
      );
      const drawn = useDrawn(viewer.tool, dispatch, words, stage, false);
      const value = React.useMemo(() => ({ viewer, dispatch, drawn, art, keys, words, stage }), [viewer, dispatch, drawn]);
      return React.createElement(BookViewProvider, { value, children: React.createElement(Inner) });
    }

    const host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    act(() => root?.render(React.createElement(PanelProvider, { value: panelOf(session, { settings: { getSnapshot: () => ({ removeBackground: false }) } as unknown as ImporterSettings }), children: React.createElement(ViewHarness) })));

    if (just) takenAs(stage, { id: tokenId, rects: [tokenRect], name: 'Goblin' });
    await act(async () => {
      take({ x: 160, y: 160 });
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(workStore.getState().draft?.statblocks[0]?.art).toMatchObject({ kind: 'crop', crop: { page: 0, rect: tokenRect } });
    expect(workStore.getState().draft?.tokens).toEqual(draft.tokens);

    figures.dispose();
  });
});
