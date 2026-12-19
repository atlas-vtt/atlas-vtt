// @vitest-environment jsdom
import type { Virtualizer } from '@tanstack/react-virtual';
import { afterEach, expect, it } from 'vitest';
import { observeScrollerRect } from '../../src/ui/common/observeScrollerRect';

afterEach(() => {
  Reflect.deleteProperty(window, 'ResizeObserver');
  document.body.replaceChildren();
});

/** A scroller that counts the reads of its size, and a virtualizer standing on it. */
function scroller(): { instance: Virtualizer<HTMLDivElement, Element>; reads: () => number } {
  const element = document.body.appendChild(document.createElement('div'));
  let reads = 0;
  Object.defineProperty(element, 'clientWidth', { get: () => (reads++, 300) });
  Object.defineProperty(element, 'clientHeight', { get: () => (reads++, 500) });
  return { instance: { scrollElement: element } as unknown as Virtualizer<HTMLDivElement, Element>, reads: () => reads };
}

it('takes a scroller\'s first size from the window\'s first report of it, reading no layout as the list mounts', () => {
  const reports: ResizeObserverCallback[] = [];
  Reflect.set(window, 'ResizeObserver', class {
    constructor(callback: ResizeObserverCallback) { reports.push(callback); }
    observe(): void { /* the window reports later */ }
    disconnect(): void { /* nothing to stop */ }
  });
  const { instance, reads } = scroller();
  const sizes: { width: number; height: number }[] = [];
  observeScrollerRect({ width: 10, height: 10 })(instance, (rect) => sizes.push(rect));
  expect([reads(), sizes], 'as it mounts').toEqual([0, []]);
  for (const report of reports) report([], {} as ResizeObserver);
  expect(sizes).toEqual([{ width: 300, height: 500 }]);
});

it('reads it at once where the window cannot observe it', () => {
  const { instance } = scroller();
  const sizes: { width: number; height: number }[] = [];
  observeScrollerRect({ width: 10, height: 10 })(instance, (rect) => sizes.push(rect));
  expect(sizes).toEqual([{ width: 300, height: 500 }]);
});
