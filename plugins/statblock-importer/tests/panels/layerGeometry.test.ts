// @vitest-environment jsdom
import { expect, it } from 'vitest';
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

it('reads the host\'s box once for every frame box a flight asks for, until the host resizes', () => {
  const { element, reads } = host();
  const geometry = new LayerGeometry(element, true);
  expect(geometry.frameBox(floating)).toEqual({ x: 50, y: 50, width: 300, height: 200 });
  expect(geometry.frameBox({ ...floating, mode: 'full' } as PanelRecord)).toEqual({ x: 40, y: 30, width: 800, height: 600 });
  expect(geometry.frame()).toEqual({ width: 800, height: 600 });
  expect(reads()).toBe(1);
  geometry.forget();
  geometry.frameBox(floating);
  expect(reads()).toBe(2);
});

it('reads it every time where the window cannot tell it of a resize', () => {
  const { element, reads } = host();
  const geometry = new LayerGeometry(element, false);
  geometry.frameBox(floating);
  geometry.frameBox(floating);
  expect(reads()).toBe(2);
});
