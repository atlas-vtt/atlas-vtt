// @vitest-environment jsdom
import React, { act, useRef } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { REST_MS } from '../../src/panels/zenBars';
import { useZenBars } from '../../src/panels/useZenBars';
import '../support/panelDom';
import { pointer, render } from './render';

let shown: { unmount: () => void } | null = null;
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  shown?.unmount();
  shown = null;
  vi.restoreAllMocks();
  vi.useRealTimers();
});

/**
 * A panel 600 by 800 at (100, 100): its header a top row 48 high and the reader's bar 42 high under it, its side panel
 * 280 wide under them, the page the rest.
 */
const BOXES: Record<string, [number, number, number, number]> = { frame: [100, 100, 700, 900], top: [100, 100, 700, 148], bar: [100, 148, 700, 190], side: [100, 190, 380, 900] };

function boxed(element: HTMLElement, name: string): void {
  const [left, top, right, bottom] = BOXES[name] ?? [0, 0, 0, 0];
  element.getBoundingClientRect = () => ({ left, top, right, bottom, x: left, y: top, width: right - left, height: bottom - top, toJSON: () => ({}) });
}

function Panel({ zen }: { zen: boolean }): React.JSX.Element {
  const frame = useRef<HTMLDivElement>(null);
  const bars = useZenBars(frame, zen);
  return React.createElement('div', { ref: (element: HTMLDivElement | null) => { frame.current = element; if (element) boxed(element, 'frame'); }, 'data-shows': bars ?? 'not zen' },
    React.createElement('header', { 'data-atlas-panel-bar': 'header', ref: (element: HTMLElement | null) => element && boxed(element, 'top') },
      React.createElement('button', { type: 'button', 'aria-haspopup': 'dialog', 'aria-expanded': false }, 'Look')),
    React.createElement('div', { className: 'bar', 'data-atlas-panel-bar': 'header', ref: (element: HTMLElement | null) => element && boxed(element, 'bar') },
      React.createElement('button', { type: 'button', className: 'bar-menu', 'aria-haspopup': 'menu', 'aria-expanded': false }, 'View')),
    React.createElement('aside', { 'data-atlas-panel-bar': 'side', ref: (element: HTMLElement | null) => element && boxed(element, 'side') },
      React.createElement('input', { 'aria-label': 'Search' })),
    React.createElement('div', { className: 'page' }, React.createElement('a', { href: '#' }, 'Link')));
}

function panel(zen = true) {
  const view = render(React.createElement(Panel, { zen }));
  shown = view;
  const frame = view.container.firstElementChild as HTMLElement;
  return { ...view, frame, shows: (): string | null => frame.getAttribute('data-shows') };
}

const frames = (ms = 32): void => act(() => { vi.advanceTimersByTime(ms); });
const move = (x: number, y: number, pointerType = 'mouse'): void => {
  pointer(window, 'pointermove', { clientX: x, clientY: y, pointerType });
  frames();
};

it('shows no bar over the page, and each bar alone while the pointer is over it, the header over either of its rows', () => {
  const { shows } = panel();
  expect(shows()).toBe('');
  move(500, 500);
  expect(shows()).toBe('');
  move(400, 120);
  expect(shows()).toBe('header');
  move(400, 170);
  expect(shows()).toBe('header');
  move(200, 500);
  expect(shows()).toBe('side');
  move(500, 500);
  expect(shows()).toBe('');
});

it('finds the header from just above the panel while the pointer moves, and lets it go once the pointer rests there', () => {
  const { shows } = panel();
  move(400, 92);
  expect(shows()).toBe('header');
  frames(REST_MS);
  expect(shows()).toBe('');
});

it('keeps the bar the pointer rests on', () => {
  const { shows } = panel();
  move(400, 120);
  frames(REST_MS * 2);
  expect(shows()).toBe('header');
});

it('keeps a bar while a field in it has the focus or something of it is open', () => {
  const { frame, shows } = panel();
  act(() => frame.querySelector('input')!.focus());
  frames();
  expect(shows()).toBe('side');
  act(() => frame.querySelector('input')!.blur());
  frames();
  expect(shows()).toBe('');
  act(() => frame.querySelector('button')!.setAttribute('aria-expanded', 'true'));
  move(500, 500);
  expect(shows()).toBe('header');
  act(() => frame.querySelector('button')!.setAttribute('aria-expanded', 'false'));
  act(() => frame.querySelector('.bar-menu')!.setAttribute('aria-expanded', 'true'));
  move(500, 500);
  expect(shows()).toBe('header');
});

it('keeps what showed as a press began until it is let go, as when moving the panel by its top row', () => {
  const { frame, shows } = panel();
  move(400, 120);
  pointer(frame.querySelector('header')!, 'pointerdown', { clientX: 400, clientY: 120 });
  move(900, 950);
  expect(shows()).toBe('header');
  pointer(window, 'pointerup', { clientX: 900, clientY: 950 });
  frames();
  expect(shows()).toBe('');
});

it('keeps the whole header through a press on the reader\'s bar', () => {
  const { frame, shows } = panel();
  move(400, 170);
  pointer(frame.querySelector('.bar')!, 'pointerdown', { clientX: 400, clientY: 170 });
  move(400, 120);
  move(500, 500);
  expect(shows()).toBe('header');
  pointer(window, 'pointerup', { clientX: 500, clientY: 500 });
  frames();
  expect(shows()).toBe('');
});

it('shows every bar on a tap on the page and hides them on the next, while a tap on a link leaves them', () => {
  const { frame, shows } = panel();
  const page = frame.querySelector<HTMLElement>('.page')!;
  const tap = (target: Element): void => {
    pointer(target, 'pointerdown', { pointerType: 'touch', clientX: 500, clientY: 500 });
    pointer(target, 'pointerup', { pointerType: 'touch', clientX: 502, clientY: 501 });
    frames();
  };
  tap(page);
  expect(shows()).toBe('header side');
  tap(page.querySelector('a')!);
  expect(shows()).toBe('header side');
  tap(page);
  expect(shows()).toBe('');
});

it('marks nothing outside Zen mode', () => {
  const { shows, rerender } = panel(false);
  move(400, 120);
  expect(shows()).toBe('not zen');
  rerender(React.createElement(Panel, { zen: true }));
  frames();
  expect(shows()).toBe('');
  rerender(React.createElement(Panel, { zen: false }));
  expect(shows()).toBe('not zen');
});

it('shows a bar that comes while the pointer is elsewhere until the pointer comes over it or rests', () => {
  const { frame, shows } = panel();
  move(500, 500);
  frame.querySelector('aside')!.removeAttribute('data-atlas-panel-bar');
  move(510, 500);
  const strip = frame.appendChild(document.createElement('nav'));
  strip.setAttribute('data-atlas-panel-bar', 'strip');
  boxed(strip, 'none');
  move(520, 500);
  expect(shows()).toBe('strip');
  frames(REST_MS);
  expect(shows()).toBe('');
});

it('skips layout reads, DOM queries, and rAF when moving outside the panel, over the page body, or during a press drag', () => {
  const { frame, shows } = panel();
  const header = frame.querySelector<HTMLElement>('header')!;
  const frameRect = vi.spyOn(frame, 'getBoundingClientRect');
  const headerRect = vi.spyOn(header, 'getBoundingClientRect');
  const barQuery = vi.spyOn(frame, 'querySelectorAll');
  const raf = vi.spyOn(window, 'requestAnimationFrame');

  // Prime the cached boxes with one move into the page body.
  move(500, 500);
  expect(shows()).toBe('');
  frameRect.mockClear();
  headerRect.mockClear();
  barQuery.mockClear();
  raf.mockClear();

  // 30 moves outside the panel (e.g. panning the map) + 30 moves across the page body do zero DOM/layout/rAF work.
  for (let i = 0; i < 30; i++) move(10 + i, 10 + i);
  for (let i = 0; i < 30; i++) move(450 + i, 450 + i);
  expect([frameRect.mock.calls.length, headerRect.mock.calls.length, barQuery.mock.calls.length, raf.mock.calls.length]).toEqual([0, 0, 0, 0]);

  // Moving onto the header shows it using cached geometry (zero getBoundingClientRect, zero querySelectorAll).
  move(400, 120);
  expect(shows()).toBe('header');
  expect([frameRect.mock.calls.length, headerRect.mock.calls.length, barQuery.mock.calls.length]).toEqual([0, 0, 0]);

  // Dragging after pointerdown skips per-frame layout reads and rAF scheduling until pointerup.
  pointer(header, 'pointerdown', { clientX: 400, clientY: 120 });
  frames();
  frameRect.mockClear();
  headerRect.mockClear();
  barQuery.mockClear();
  raf.mockClear();
  for (let i = 0; i < 20; i++) move(420 + i * 5, 200 + i * 5);
  expect(shows()).toBe('header');
  expect([frameRect.mock.calls.length, headerRect.mock.calls.length, barQuery.mock.calls.length, raf.mock.calls.length]).toEqual([0, 0, 0, 0]);
  pointer(window, 'pointerup', { clientX: 600, clientY: 500 });
  frames();
  expect(shows()).toBe('');
});

it('does not lock mid-flight geometry while data-flying or animating and refreshes on pointerenter and data-place changes', () => {
  const { frame, shows } = panel();
  const header = frame.querySelector<HTMLElement>('header')!;
  const setOffset = (dx: number): void => {
    const shift = (el: HTMLElement, name: string): void => {
      const [left, top, right, bottom] = BOXES[name] ?? [0, 0, 0, 0];
      el.getBoundingClientRect = () => ({ left: left + dx, top, right: right + dx, bottom, x: left + dx, y: top, width: right - left, height: bottom - top, toJSON: () => ({}) });
    };
    shift(frame, 'frame');
    shift(header, 'top');
    shift(frame.querySelector<HTMLElement>('.bar')!, 'bar');
    shift(frame.querySelector<HTMLElement>('aside')!, 'side');
  };

  // Start mid-flight shifted by +300px, read geometry during flight, then land at +0px.
  act(() => frame.setAttribute('data-flying', 'true'));
  setOffset(300);
  move(500, 120);
  expect(shows()).toBe('header');
  setOffset(0);
  act(() => frame.removeAttribute('data-flying'));
  // Once settled at original position, hovering the landed header works immediately (not stuck at +300px).
  move(150, 120);
  expect(shows()).toBe('header');

  // Shifting viewport offset without resizing (workspace split) recovers on pointerenter.
  move(500, 500);
  expect(shows()).toBe('');
  setOffset(250);
  pointer(frame, 'pointerenter', { clientX: 650, clientY: 500 });
  move(650, 120);
  expect(shows()).toBe('header');

  // Changing data-place also invalidates cached geometry.
  move(650, 500);
  setOffset(0);
  act(() => frame.setAttribute('data-place', 'right'));
  move(150, 120);
  expect(shows()).toBe('header');
});

it('ignores style and class mutations on descendants so virtualized lists never invalidate panel geometry', () => {
  const { frame, shows } = panel();
  const page = frame.querySelector<HTMLElement>('.page')!;
  const frameRect = vi.spyOn(frame, 'getBoundingClientRect');
  move(500, 500);
  expect(shows()).toBe('');
  frameRect.mockClear();

  act(() => {
    page.style.transform = 'translateY(120px)';
    page.classList.add('scrolled');
  });
  move(510, 510);
  expect(frameRect).not.toHaveBeenCalled();
});
