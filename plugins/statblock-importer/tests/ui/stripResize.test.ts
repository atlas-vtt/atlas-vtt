// @vitest-environment jsdom
import React, { act, useRef, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ImporterSettings } from '../../src/plugin/importerSettings';
import { SIDE_WIDTH } from '../../src/ui/read/sideWidth';
import { StripResizeHandle } from '../../src/ui/scan/book/StripResizeHandle';
import { STRIP_WIDTH, STRIP_WIDTH_PROPERTY } from '../../src/ui/scan/book/stripWidth';
import { NO_WATCH } from '../../src/library/watchedFolders';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

/** How wide the book's grid is laid out: its share for the strip is 800 pixels. */
const ROOM = 2000;

/** The book's grid as the book view holds it: the strip's width from the settings, and the handle on its edge. */
function Grid({ settings }: { settings: ImporterSettings }): React.JSX.Element {
  const width = useSyncExternalStore(settings.subscribe, () => settings.getSnapshot().stripWidth);
  const grid = useRef<HTMLDivElement>(null);
  const style = { [STRIP_WIDTH_PROPERTY]: `${width}px` } as React.CSSProperties;
  return React.createElement('div', { ref: grid, className: 'grid', style }, React.createElement(StripResizeHandle, { grid, width, onResize: (next) => settings.setStripWidth(next) }));
}

/** A pointer event as the browser sends it; jsdom has no `PointerEvent`. */
function pointer(target: Element, type: string, clientX: number): void {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX, button: 0 });
  Object.defineProperty(event, 'pointerId', { value: 1 });
  act(() => {
    target.dispatchEvent(event);
  });
}

const CAPTURE = ['setPointerCapture', 'hasPointerCapture', 'releasePointerCapture'] as const;

let saved: unknown[];
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(async () => {
  saved = [];
  const settings = new ImporterSettings({ loadData: () => Promise.resolve({ stripWidth: 500 }), saveData: async (data) => void saved.push(data) });
  await settings.load();
  // jsdom has no pointer capture.
  let captured = false;
  Object.assign(HTMLElement.prototype, {
    setPointerCapture: () => void (captured = true),
    hasPointerCapture: () => captured,
    releasePointerCapture: () => void (captured = false),
  });
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(ROOM);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root.render(React.createElement(Grid, { settings })));
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  for (const name of CAPTURE) Reflect.deleteProperty(HTMLElement.prototype, name);
});

const grid = (): HTMLElement => host.querySelector<HTMLElement>('.grid') as HTMLElement;
const handle = (): HTMLElement => host.querySelector<HTMLElement>('.asi-book-resize') as HTMLElement;
const shown = (): string => grid().style.getPropertyValue(STRIP_WIDTH_PROPERTY);

describe('the strip\'s resize handle', () => {
  it('widens the strip as it is dragged towards the spread, and keeps the width once it is let go', () => {
    pointer(handle(), 'pointerdown', 1500);
    pointer(handle(), 'pointermove', 1450);
    pointer(handle(), 'pointermove', 1380);
    expect([shown(), saved]).toEqual(['620px', []]);
    pointer(handle(), 'pointerup', 1380);
    expect([shown(), saved]).toEqual(['620px', [{ stripWidth: 620, sideWidth: SIDE_WIDTH.default, openLinksInAtlas: true, pageTurnAnimation: true, pageTurnSound: true, removeBackground: true, watch: NO_WATCH }]]);
  });

  it('holds the strip within its limits however far it is dragged', () => {
    pointer(handle(), 'pointerdown', 1500);
    pointer(handle(), 'pointermove', 100);
    expect(shown()).toBe('800px');
    pointer(handle(), 'pointermove', 1900);
    expect(shown()).toBe(`${STRIP_WIDTH.min}px`);
  });

  it('puts the width chosen back when the drag is cancelled, and keeps nothing', () => {
    pointer(handle(), 'pointerdown', 1500);
    pointer(handle(), 'pointermove', 1400);
    pointer(handle(), 'pointercancel', 1400);
    expect([shown(), saved]).toEqual(['500px', []]);
  });

  it('sets the strip back to its default width on a double click', () => {
    for (let press = 0; press < 2; press++) {
      pointer(handle(), 'pointerdown', 1500);
      pointer(handle(), 'pointerup', 1500);
    }
    act(() => {
      handle().dispatchEvent(new MouseEvent('dblclick', { bubbles: true, button: 0 }));
    });
    expect([shown(), saved]).toEqual([`${STRIP_WIDTH.default}px`, [{ stripWidth: STRIP_WIDTH.default, sideWidth: SIDE_WIDTH.default, openLinksInAtlas: true, pageTurnAnimation: true, pageTurnSound: true, removeBackground: true, watch: NO_WATCH }]]);
  });
});
