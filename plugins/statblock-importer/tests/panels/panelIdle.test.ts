// @vitest-environment jsdom
import React, { act, useRef } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { IDLE_DELAY_MS, usePanelIdle } from '../../src/panels/usePanelIdle';
import '../support/panelDom';
import { pointer, render } from './render';

let shown: { unmount: () => void } | null = null;
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  shown?.unmount();
  shown = null;
  vi.useRealTimers();
});

function Panel({ floating }: { floating: boolean }): React.JSX.Element {
  const frame = useRef<HTMLDivElement>(null);
  const idle = usePanelIdle(frame, floating);
  return React.createElement('div', { ref: frame, 'data-idle': idle ? '' : undefined }, React.createElement('input', { 'aria-label': 'Search' }));
}

function panel(floating = true) {
  const view = render(React.createElement(Panel, { floating }));
  shown = view;
  const frame = view.container.firstElementChild as HTMLElement;
  const field = frame.querySelector('input')!;
  return { ...view, frame, field, idle: (): boolean => frame.hasAttribute('data-idle') };
}

const wait = (ms: number): void => act(() => { vi.advanceTimersByTime(ms); });

it('settles idle a moment after it opens away from the pointer, and shows at once when the pointer comes', () => {
  const { frame, idle } = panel();
  wait(IDLE_DELAY_MS - 1);
  expect(idle()).toBe(false);
  wait(1);
  expect(idle()).toBe(true);
  pointer(frame, 'pointerenter');
  expect(idle()).toBe(false);
});

it('goes idle only once the pointer has stayed away, so passing over the edge does not flicker', () => {
  const { frame, idle } = panel();
  pointer(frame, 'pointerenter', { pointerType: 'pen' });
  pointer(frame, 'pointerleave', { pointerType: 'pen' });
  wait(IDLE_DELAY_MS / 2);
  pointer(frame, 'pointerenter', { pointerType: 'pen' });
  wait(IDLE_DELAY_MS);
  expect(idle()).toBe(false);
  pointer(frame, 'pointerleave', { pointerType: 'pen' });
  wait(IDLE_DELAY_MS);
  expect(idle()).toBe(true);
});

it('never goes idle after a touch', () => {
  const { frame, idle } = panel();
  pointer(frame, 'pointerdown', { pointerType: 'touch' });
  pointer(window, 'pointerup', { pointerType: 'touch' });
  pointer(frame, 'pointerleave', { pointerType: 'touch' });
  wait(IDLE_DELAY_MS * 4);
  expect(idle()).toBe(false);
});

it('never goes idle while full, and a panel going full shows its chrome again', () => {
  const full = panel(false);
  wait(IDLE_DELAY_MS * 4);
  expect(full.idle()).toBe(false);
  full.unmount();
  shown = null;

  const { idle, rerender } = panel();
  wait(IDLE_DELAY_MS);
  expect(idle()).toBe(true);
  rerender(React.createElement(Panel, { floating: false }));
  expect(idle()).toBe(false);
});

it('keeps its chrome while a field in it has focus, and rests once the field lets go', () => {
  const { frame, idle, field } = panel();
  pointer(frame, 'pointerenter');
  act(() => field.focus());
  pointer(frame, 'pointerleave');
  wait(IDLE_DELAY_MS * 4);
  expect(idle()).toBe(false);
  act(() => field.blur());
  wait(IDLE_DELAY_MS);
  expect(idle()).toBe(true);
});

it('keeps its chrome while a press that began in it is held, as when moving or resizing it', () => {
  const { frame, idle } = panel();
  pointer(frame, 'pointerdown');
  pointer(frame, 'pointerleave');
  wait(IDLE_DELAY_MS * 4);
  expect(idle()).toBe(false);
  pointer(window, 'pointerup');
  wait(IDLE_DELAY_MS);
  expect(idle()).toBe(true);
});
