// @vitest-environment jsdom
import React, { act, Profiler } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ComingEdits } from '../../src/scanJob/book/comingEdits';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import { PanelProvider } from '../../src/ui/panel/PanelContext';
import { ScanKeys } from '../../src/ui/read/scanKeys';
import { ArtSources } from '../../src/ui/scan/book/artSources';
import { BookViewProvider } from '../../src/ui/scan/book/BookContext';
import { initialViewer, viewerReducer, type ViewerAction } from '../../src/ui/scan/book/viewerState';
import { createCutStage } from '../../src/ui/cut/cutStage';
import { WordCache } from '../../src/ui/scan/book/wordCache';
import { TokenLayer } from '../../src/ui/tokens/TokenLayer';
import { TokenSide } from '../../src/ui/tokens/TokenSide';
import { bookPdf } from '../scanJob/scanFixtures';
import { panelOf } from '../support/panelStandIn';
import { sessionStandIn } from '../support/sessionStandIn';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

const PAGE_BOX = { left: 0, top: 0, right: 300, bottom: 400, x: 0, y: 0, width: 300, height: 400, toJSON: () => ({}) } as DOMRect;

let root: Root | null = null;

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe('TokenLayer drag smoothness and TokenSide render isolation', () => {
  it('updates live crop preview without dispatching dragMove or querying layout during pointermove', () => {
    const getRect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(PAGE_BOX);
    Object.defineProperty(HTMLElement.prototype, 'setPointerCapture', { configurable: true, value: () => undefined });
    const draft = draftOf(bookPdf('drag-sha', 'Bestiary.pdf', 4), [], { templateId: null, createMode: 'new', folder: 'Bestiary' });
    const { session } = sessionStandIn({
      document: { info: { pageCount: 4 }, pageSize: () => ({ width: 600, height: 800 }), cachedPageImage: () => null, pageImage: () => new Promise(() => undefined) },
      atlas: { subscribe: () => () => undefined, getSnapshot: () => null },
    }, { state: { draft }, extraction: { book: { busy: false, coming: new ComingEdits() } } });

    const actions: ViewerAction[] = [];
    const committed: { page: number; rect: readonly number[] }[] = [];
    let sideRenders = 0;
    let siblingLayerRenders = 0;
    const art = new ArtSources({ vaultSrc: () => null, cropPicture: () => new Promise(() => undefined) });
    const stage = createCutStage();
    const words = new WordCache(async () => []);
    const keys = new ScanKeys();
    const noop = (): void => undefined;

    function Harness(): React.JSX.Element {
      const [viewer, rawDispatch] = React.useReducer(viewerReducer, undefined, () => viewerReducer(initialViewer(0), { type: 'mode', mode: 'tokens' }));
      const dispatch = React.useCallback((action: ViewerAction) => {
        actions.push(action);
        rawDispatch(action);
      }, []);
      const drawn = React.useCallback((crop: { page: number; rect: readonly number[] }) => {
        committed.push(crop);
        rawDispatch({ type: 'dragEnd' });
      }, []);
      const value = React.useMemo(() => ({ viewer, dispatch, drawn, art, keys, words, stage }), [viewer, dispatch, drawn]);
      return React.createElement(PanelProvider, {
        value: panelOf(session),
        children: React.createElement(BookViewProvider, {
          value,
          children: [
            React.createElement(Profiler, { key: 'side', id: 'side', onRender: () => { sideRenders++; } }, React.createElement(TokenSide, { tokensOnly: true, tokenList: viewer.tokenList, onOptions: noop, onUndo: noop })),
            React.createElement(TokenLayer, { key: 'p0', page: 0 }),
            React.createElement(Profiler, { key: 'sibling', id: 'sibling', onRender: () => { siblingLayerRenders++; } }, React.createElement(TokenLayer, { page: 1 })),
          ],
        }),
      });
    }

    const host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    act(() => root?.render(React.createElement(Harness)));

    const layer = host.querySelector('.asi-token-layer')!;
    getRect.mockClear();

    act(() => {
      layer.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 150, clientY: 150 }));
    });
    // The press becomes a drag as it moves.
    act(() => {
      layer.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, button: 0, clientX: 154, clientY: 158 }));
    });
    act(() => {
      layer.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, button: 0, clientX: 156, clientY: 158 }));
    });
    const rectsAfterDown = getRect.mock.calls.length;
    const sideAfterDown = sideRenders;
    const siblingAfterDown = siblingLayerRenders;

    for (let step = 1; step <= 30; step++) {
      act(() => {
        layer.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, button: 0, clientX: 150 + step * 2, clientY: 150 }));
      });
    }

    // Live preview reflects the latest pointer position without re-rendering TokenSide or querying getBoundingClientRect.
    const cropEl = host.querySelector<HTMLElement>('.asi-book-crop');
    expect(cropEl).not.toBeNull();
    expect(cropEl?.style.width).toBe('40%');
    expect(rectsAfterDown).toBe(2);
    expect(getRect.mock.calls.length).toBe(rectsAfterDown);
    expect(actions.filter((action) => action.type === 'dragMove')).toHaveLength(0);
    expect(sideRenders).toBe(sideAfterDown);
    expect(siblingLayerRenders).toBe(siblingAfterDown);

    act(() => {
      layer.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 0, clientX: 210, clientY: 150 }));
    });

    expect(committed).toEqual([{ page: 0, rect: [180, 180, 420, 420] }]);
    expect(host.querySelector('.asi-book-crop')).toBeNull();
    Reflect.deleteProperty(HTMLElement.prototype, 'setPointerCapture');
  });

  it('does not re-render an untouched page TokenLayer when renaming a token on another page', () => {
    const initial = draftOf(bookPdf('rename-sha', 'Bestiary.pdf', 4), [], { templateId: null, createMode: 'new', folder: 'Bestiary' });
    const draft = {
      ...initial,
      tokens: [
        { id: 't1', name: 'Goblin', crop: { page: 0, rect: [20, 20, 120, 120] as [number, number, number, number] } },
        { id: 't2', name: 'Ogre', crop: { page: 2, rect: [20, 20, 120, 120] as [number, number, number, number] } },
      ],
    };
    const { session, state: workStore } = sessionStandIn({
      document: { info: { pageCount: 4 }, pageSize: () => ({ width: 600, height: 800 }), cachedPageImage: () => null, pageImage: () => new Promise(() => undefined) },
      atlas: { subscribe: () => () => undefined, getSnapshot: () => null },
    }, { state: { draft }, extraction: { book: { busy: false, coming: new ComingEdits() } } });

    const viewer = viewerReducer(initialViewer(0), { type: 'mode', mode: 'tokens' });
    const value = {
      viewer,
      dispatch: () => undefined,
      drawn: () => undefined,
      art: new ArtSources({ vaultSrc: () => null, cropPicture: () => new Promise(() => undefined) }),
      keys: new ScanKeys(),
      words: new WordCache(async () => []),
      stage: createCutStage(),
    };
    let page0Renders = 0;
    let page2Renders = 0;

    const host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    act(() => root?.render(
      React.createElement(PanelProvider, {
        value: panelOf(session),
        children: React.createElement(BookViewProvider, {
          value,
          children: [
            React.createElement(Profiler, { key: 'page0', id: 'page0', onRender: () => { page0Renders++; } }, React.createElement(TokenLayer, { page: 0 })),
            React.createElement(Profiler, { key: 'page2', id: 'page2', onRender: () => { page2Renders++; } }, React.createElement(TokenLayer, { page: 2 })),
          ],
        }),
      }),
    ));

    const page0Before = page0Renders;
    const page2Before = page2Renders;

    // Simulate 10 keystrokes renaming the token on page 2 while viewing page 0.
    for (let i = 0; i < 10; i++) {
      act(() => {
        workStore.setState((state) => ({
          draft: state.draft ? {
            ...state.draft,
            tokens: state.draft.tokens.map((token) => (token.id === 't2' ? { ...token, name: `Ogre ${i}` } : token)),
          } : null,
        }));
      });
    }

    expect(page0Renders).toBe(page0Before);
    expect(page2Renders).toBeGreaterThanOrEqual(page2Before + 10);
    expect(host.textContent).toContain('Ogre 9');
  });

  it('takes a press let go where it began as a click, which draws no square, and reads the pages\' place again after a scroll', () => {
    let currentBox = { ...PAGE_BOX };
    const getRect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => currentBox);
    Object.defineProperty(HTMLElement.prototype, 'setPointerCapture', { configurable: true, value: () => undefined });
    const draft = draftOf(bookPdf('scroll-sha', 'Bestiary.pdf', 4), [], { templateId: null, createMode: 'new', folder: 'Bestiary' });
    const { session } = sessionStandIn({
      document: { info: { pageCount: 4 }, pageSize: () => ({ width: 600, height: 800 }), cachedPageImage: () => null, pageImage: () => new Promise(() => undefined) },
      atlas: { subscribe: () => () => undefined, getSnapshot: () => null },
    }, { state: { draft }, extraction: { book: { busy: false, coming: new ComingEdits() } } });

    const actions: ViewerAction[] = [];
    const committed: { page: number; rect: readonly number[] }[] = [];
    const art = new ArtSources({ vaultSrc: () => null, cropPicture: () => new Promise(() => undefined) });
    const stage = createCutStage();
    const words = new WordCache(async () => []);
    const keys = new ScanKeys();

    function Harness(): React.JSX.Element {
      const [viewer, rawDispatch] = React.useReducer(viewerReducer, undefined, () => viewerReducer(initialViewer(0), { type: 'mode', mode: 'tokens' }));
      const dispatch = React.useCallback((action: ViewerAction) => {
        actions.push(action);
        rawDispatch(action);
      }, []);
      const drawn = React.useCallback((crop: { page: number; rect: readonly number[] }) => {
        committed.push(crop);
        rawDispatch({ type: 'dragEnd' });
      }, []);
      const value = React.useMemo(() => ({ viewer, dispatch, drawn, art, keys, words, stage }), [viewer, dispatch, drawn]);
      return React.createElement(PanelProvider, {
        value: panelOf(session),
        children: React.createElement(BookViewProvider, { value, children: React.createElement(TokenLayer, { page: 0 }) }),
      });
    }

    const host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    act(() => root?.render(React.createElement(Harness)));

    const layer = host.querySelector('.asi-token-layer')!;
    // A hand that shakes by two pixels is no drag.
    act(() => {
      layer.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 20, clientY: 20 }));
      layer.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 0, clientX: 22, clientY: 22 }));
    });
    expect(actions).toEqual([]);
    expect(host.querySelector('.asi-book-crop')).toBeNull();

    // Mid-drag scroll invalidates cached dragBounds so coordinates stay accurate.
    getRect.mockClear();
    act(() => {
      layer.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 20, clientY: 20 }));
    });
    expect(getRect).toHaveBeenCalledTimes(1);

    currentBox = { ...PAGE_BOX, top: -100, bottom: 300, y: -100 };
    act(() => {
      window.dispatchEvent(new Event('scroll'));
      layer.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, button: 0, clientX: 120, clientY: -80 }));
      layer.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 0, clientX: 120, clientY: -80 }));
    });
    expect(getRect).toHaveBeenCalledTimes(2);
    expect(committed).toEqual([{ page: 0, rect: [0, 0, 400, 400] }]);
    Reflect.deleteProperty(HTMLElement.prototype, 'setPointerCapture');
  });

  it('draws from the corner while Alt is held, at once, and draws nothing once Escape has let go of the square', () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(PAGE_BOX);
    Object.defineProperty(HTMLElement.prototype, 'setPointerCapture', { configurable: true, value: () => undefined });
    const draft = draftOf(bookPdf('alt-sha', 'Bestiary.pdf', 4), [], { templateId: null, createMode: 'new', folder: 'Bestiary' });
    const { session } = sessionStandIn({
      document: { info: { pageCount: 4 }, pageSize: () => ({ width: 600, height: 800 }), cachedPageImage: () => null, pageImage: () => new Promise(() => undefined) },
      atlas: { subscribe: () => () => undefined, getSnapshot: () => null },
    }, { state: { draft }, extraction: { book: { busy: false, coming: new ComingEdits() } } });
    const committed: (readonly number[])[] = [];
    const still = {
      art: new ArtSources({ vaultSrc: () => null, cropPicture: () => new Promise(() => undefined) }), keys: new ScanKeys(), words: new WordCache(async () => []), stage: createCutStage(),
    };
    let cancel: () => void = () => undefined;
    function Harness(): React.JSX.Element {
      const [viewer, dispatch] = React.useReducer(viewerReducer, undefined, () => viewerReducer(initialViewer(0), { type: 'mode', mode: 'tokens' }));
      cancel = () => dispatch({ type: 'cancel' });
      const drawn = (crop: { rect: readonly number[] }): void => {
        committed.push(crop.rect);
        dispatch({ type: 'dragEnd' });
      };
      return React.createElement(PanelProvider, {
        value: panelOf(session),
        children: React.createElement(BookViewProvider, { value: { ...still, viewer, dispatch, drawn }, children: React.createElement(TokenLayer, { page: 0 }) }),
      });
    }
    const host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    act(() => root?.render(React.createElement(Harness)));
    const send = (type: string, clientX: number, altKey = false): void => act(() => {
      host.querySelector('.asi-token-layer')?.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0, clientX, clientY: 150, altKey }));
    });
    const alt = (type: string): boolean => {
      const event = new KeyboardEvent(type, { key: 'Alt', bubbles: true, cancelable: true });
      act(() => void document.body.dispatchEvent(event));
      return event.defaultPrevented;
    };
    const shown = (): (string | undefined)[] => {
      const style = host.querySelector<HTMLElement>('.asi-book-crop')?.style;
      return [style?.left, style?.width];
    };

    expect(alt('keydown')).toBe(false);
    send('pointerdown', 150);
    send('pointermove', 160);
    send('pointermove', 180);
    const middle = shown();
    const kept = alt('keydown');
    const corner = shown();
    alt('keyup');
    expect([middle, kept, corner, shown()]).toEqual([['40%', '20%'], true, ['50%', '10%'], middle]);
    send('pointermove', 180, true);
    expect(shown()).toEqual(corner);
    send('pointerup', 180, true);
    expect(committed).toEqual([[300, 300, 360, 360]]);

    send('pointerdown', 150);
    send('pointermove', 160);
    send('pointermove', 180);
    act(cancel);
    send('pointerup', 180);
    expect([shown(), committed.length]).toEqual([[undefined, undefined], 1]);
    Reflect.deleteProperty(HTMLElement.prototype, 'setPointerCapture');
  });
});
