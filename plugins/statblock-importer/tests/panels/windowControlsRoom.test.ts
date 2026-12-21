// @vitest-environment jsdom
import React, { act, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { CONTROLS_SHIFT, useWindowControlsRoom } from '../../src/panels/useWindowControlsRoom';
import { WindowButtons } from '../../src/panels/WindowButtons';
import '../support/panelDom';
import { render } from './render';

let shown: { unmount: () => void } | null = null;
afterEach(() => {
  shown?.unmount();
  shown = null;
  document.body.replaceChildren();
});

/** Makes `element` report `box` as where it stands, whatever its styles. */
function standsAt(element: Element, box: { left: number; top: number; width: number; height: number }): void {
  const rect = { ...box, right: box.left + box.width, bottom: box.top + box.height, x: box.left, y: box.top };
  element.getBoundingClientRect = (): DOMRect => ({ ...rect, toJSON: () => rect }) as DOMRect;
}

/** A panel whose buttons stand at the top right of a 1000 px wide view, 104 px wide. */
function Panel(): React.JSX.Element {
  const frame = useRef<HTMLDivElement>(null);
  useWindowControlsRoom(frame, 'full');
  const buttons = (element: HTMLDivElement | null): void => {
    if (element) standsAt(element, { left: 888, top: 8, width: 104, height: 32 });
  };
  return React.createElement('div', { ref: frame, className: 'asi-panel' }, React.createElement('div', { className: 'asi-panel__buttons', ref: buttons }));
}

function windowControls(box: { left: number; top: number; width: number; height: number }): void {
  standsAt(document.body.createDiv({ cls: 'titlebar-button-container mod-right' }), box);
}

function shiftOf(): string {
  const view = render(React.createElement(Panel));
  shown = view;
  return view.container.querySelector<HTMLElement>('.asi-panel')!.style.getPropertyValue(CONTROLS_SHIFT);
}

it('moves the buttons left of a frameless window\'s own buttons lying over them', () => {
  windowControls({ left: 860, top: 0, width: 140, height: 40 });
  // Their right edge (992) clears the controls' left (860) by the bar's gap of 8.
  expect(shiftOf()).toBe('140px');
});

it('leaves the buttons in their corner without window buttons (macOS, a framed window)', () => {
  expect(shiftOf()).toBe('');
});

it('skips reading buttons layout when the window has no frameless controls', () => {
  const rect = vi.fn(() => ({ left: 888, top: 8, width: 104, height: 32, right: 992, bottom: 40, x: 888, y: 8, toJSON: () => ({}) }) as DOMRect);
  function TrackedPanel(): React.JSX.Element {
    const frame = useRef<HTMLDivElement>(null);
    useWindowControlsRoom(frame, 'full');
    const buttons = (element: HTMLDivElement | null): void => {
      if (element) element.getBoundingClientRect = rect;
    };
    return React.createElement('div', { ref: frame, className: 'asi-panel' }, React.createElement('div', { className: 'asi-panel__buttons', ref: buttons }));
  }
  const view = render(React.createElement(TrackedPanel));
  shown = view;
  expect(rect).not.toHaveBeenCalled();
});

it('leaves them where the window buttons lie elsewhere (a panel lower down the view)', () => {
  windowControls({ left: 860, top: 0, width: 140, height: 4 });
  expect(shiftOf()).toBe('');
});

it('skips measuring while a panel is moving or resizing', () => {
  windowControls({ left: 860, top: 0, width: 140, height: 40 });
  function MovingPanel(): React.JSX.Element {
    const frame = useRef<HTMLDivElement>(null);
    useWindowControlsRoom(frame, 'floating');
    const buttons = (element: HTMLDivElement | null): void => {
      if (element) standsAt(element, { left: 888, top: 8, width: 104, height: 32 });
    };
    return React.createElement('div', { ref: frame, className: 'asi-panel', 'data-resizing': 'se' }, React.createElement('div', { className: 'asi-panel__buttons', ref: buttons }));
  }
  const view = render(React.createElement(MovingPanel));
  shown = view;
  expect(view.container.querySelector<HTMLElement>('.asi-panel')!.style.getPropertyValue(CONTROLS_SHIFT)).toBe('');
});

it('measures a panel just mounted when the window reports its size, not as it mounts, where it can observe it', () => {
  windowControls({ left: 860, top: 0, width: 140, height: 40 });
  const reports: ResizeObserverCallback[] = [];
  const Watch = class {
    constructor(callback: ResizeObserverCallback) { reports.push(callback); }
    observe(): void { /* the window reports later */ }
    disconnect(): void { /* nothing to stop */ }
  };
  Reflect.set(window, 'ResizeObserver', Watch);
  try {
    const view = render(React.createElement(Panel));
    shown = view;
    const frame = view.container.querySelector<HTMLElement>('.asi-panel')!;
    expect(frame.style.getPropertyValue(CONTROLS_SHIFT), 'as it mounts').toBe('');
    for (const report of [...reports]) report([], {} as ResizeObserver);
    expect(frame.style.getPropertyValue(CONTROLS_SHIFT), 'once the window reports').toBe('140px');
  } finally {
    Reflect.deleteProperty(window, 'ResizeObserver');
  }
});

it('shifts popout book-window buttons left of frameless window controls (e.g. Atlas Sidebar hover controls on Windows/Linux)', () => {
  windowControls({ left: 860, top: 0, width: 140, height: 40 });
  const frame = document.body.createDiv({ cls: 'asi-importer asi-book-window' });
  const controls = frame.createDiv();
  const held = { subscribe: () => () => undefined, getSnapshot: () => false };
  const root = createRoot(controls);
  shown = { unmount: () => act(() => root.unmount()) };
  act(() => root.render(React.createElement(WindowButtons, { frame, held, onBack: () => undefined })));
  const buttons = frame.querySelector<HTMLElement>('.asi-book-window__buttons')!;
  standsAt(buttons, { left: 960, top: 8, width: 32, height: 32 });
  // Trigger body class change (e.g. Atlas Sidebar enabling clutter-free mode in the popout window).
  document.body.classList.add('atlas-hide-window-controls');
  window.dispatchEvent(new Event('resize'));
  // Right edge 992 clears controls left 860 by 8px gap → 140px shift (moves both Back to Atlas and Cheat Sheet).
  expect(frame.style.getPropertyValue(CONTROLS_SHIFT)).toBe('140px');
});
