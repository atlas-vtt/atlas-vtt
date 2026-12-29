// @vitest-environment jsdom
import React, { act, useReducer } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { FlashMarks } from '../../src/ui/read/PageMarks';
import { ReaderProvider } from '../../src/ui/read/ReaderContext';
import { focusReducer, IDLE, type FocusAction } from '../../src/ui/read/readerFocus';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.replaceChildren();
});

/** Two pages beside each other, the fifth and the sixth, and what the pointer or the keys do to them. */
function spread(): { readonly frames: () => string[][]; readonly act: (action: FocusAction) => void } {
  let send: React.Dispatch<FocusAction> = () => undefined;
  function Spread(): React.JSX.Element {
    const [focus, dispatchFocus] = useReducer(focusReducer, IDLE);
    send = dispatchFocus;
    const pages = [4, 5].map((page) => React.createElement('div', { key: page, className: 'page' }, React.createElement(FlashMarks, { pageIndex: page, page: { width: 600, height: 800 } })));
    return React.createElement(ReaderProvider, { value: { focus, dispatchFocus, mark: null, go: () => undefined, link: () => null }, children: pages });
  }
  const host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  act(() => root?.render(React.createElement(Spread)));
  const box = (rect: Element): string => ['x', 'y', 'width', 'height'].map((name) => rect.getAttribute(name)).join(' ');
  return {
    frames: () => [...host.querySelectorAll('.page')].map((page) => [...page.querySelectorAll('.asi-reader-frame')].map(box)),
    act: (action) => act(() => send(action)),
  };
}

const FRAME: FocusAction = { type: 'frame', page: 4, parts: [{ page: 4, rect: [40, 500, 280, 780] }, { page: 5, rect: [40, 30, 280, 100] }, { page: 5, rect: [310, 30, 560, 90] }] };

describe('a printed statblock a note asked for', () => {
  it('is outlined on every page it is on, and stays so past the time a lit link settles in', () => {
    const pages = spread();
    pages.act(FRAME);
    pages.act({ type: 'settle' });
    pages.act({ type: 'shown', pages: [4, 5] });
    expect(pages.frames()).toEqual([['40 500 240 280'], ['40 30 240 70', '310 30 250 60']]);
  });

  it('stays as the pages it runs over are turned one by one', () => {
    const pages = spread();
    pages.act(FRAME);
    pages.act({ type: 'shown', pages: [5] });
    pages.act({ type: 'shown', pages: [4] });
    expect(pages.frames()).toEqual([['40 500 240 280'], ['40 30 240 70', '310 30 250 60']]);
  });

  it.each<FocusAction>([{ type: 'close' }, { type: 'press', page: 5 }, { type: 'shown', pages: [8, 9] }])('goes as the user goes on: $type', (action) => {
    const pages = spread();
    pages.act(FRAME);
    pages.act(action);
    expect(pages.frames()).toEqual([[], []]);
  });
});
