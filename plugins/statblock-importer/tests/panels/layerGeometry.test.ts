// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { LayerGeometry } from '../../src/panels/layerGeometry';
import type { PanelRecord } from '../../src/panels/panelPlace';

/** A host standing at (40, 30), 800 by 600, that counts the reads of its layout. */
function host(): { element: HTMLElement; reads: () => number } {
  const element = document.body.appendChild(document.createElement('div'));
  let reads = 0;
  element.getBoundingClientRect = (): DOMRect => { reads++; return { left: 40, top: 30, width: 800, height: 600 } as DOMRect; };
  Object.defineProperty(element, 'clientWidth', { get: () => 800 });
  Object.defineProperty(element, 'clientHeight', { get: () => 600 });
  return { element, reads: () => reads };
}

const floating = { mode: 'floating', rect: { x: 10, y: 20, width: 300, height: 200 } } as PanelRecord;

/** A window that tells of resizes: what it was asked to watch, and how to tell it. */
function watching(): { watched: () => Element | null; resize: () => void } {
  let told: (() => void) | null = null;
  let watched: Element | null = null;
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { told = callback; }
    observe(element: Element): void { watched = element; }
    disconnect(): void { watched = null; }
  });
  return { watched: () => watched, resize: () => told?.() };
}

afterEach(() => vi.unstubAllGlobals());

it('reads the host\'s box once for every frame box a flight asks for, until the host resizes, and tells of the resize', () => {
  const window = watching();
  const { element, reads } = host();
  let resizes = 0;
  const geometry = new LayerGeometry(element, () => resizes++);
  expect(window.watched()).toBe(element);
  expect(geometry.frameBox(floating)).toEqual({ x: 50, y: 50, width: 300, height: 200 });
  expect(geometry.frameBox({ ...floating, mode: 'full' } as PanelRecord)).toEqual({ x: 40, y: 30, width: 800, height: 600 });
  expect(geometry.frame()).toEqual({ width: 800, height: 600 });
  expect(reads()).toBe(1);
  window.resize();
  expect(resizes).toBe(1);
  geometry.frameBox(floating);
  expect(reads()).toBe(2);
  geometry.dispose();
  expect(window.watched()).toBeNull();
});

it('reads it every time where the window cannot tell it of a resize', () => {
  const { element, reads } = host();
  const geometry = new LayerGeometry(element, () => undefined);
  geometry.frameBox(floating);
  geometry.frameBox(floating);
  expect(reads()).toBe(2);
});
