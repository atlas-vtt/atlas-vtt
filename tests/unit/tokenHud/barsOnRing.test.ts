// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Point, Text, type Container } from 'pixi.js';
import { TokenUIRenderer } from '../../../src/app/pixi/TokenUIRenderer';
import { createViewAtlasStore } from '../../../src/app/storeFactory';
import type { Character } from '../../../src/app/types';
import { createInMemoryApp } from '../../mocks/inMemoryVault';
import { stubJsdomGraphics } from '../../mocks/jsdomGraphics';
import { HP, STRESS } from '../../mocks/resourceFixtures';

const hero: Character = { id: 'hero', kind: 'character', name: 'Mira', showNameplate: true, imagePath: 'hero.png', x: 0, y: 0,
  resources: { hp: { current: 7, max: 10 }, stress: { current: 2, max: 6 } } };

let restoreGraphics: () => void;
let ui: TokenUIRenderer;
beforeEach(() => {
  restoreGraphics = stubJsdomGraphics();
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'setTimeout', 'clearTimeout'] });
  const { app } = createInMemoryApp({ files: {} });
  const store = createViewAtlasStore(app, `ring-${Math.random()}`);
  store.setState({ persistenceEnabled: false, grid: { ...store.getState().grid, size: 70 }, objects: { ...store.getState().objects, tokens: { hero } } });
  ui = new TokenUIRenderer(store);
  ui.resourceDefsProvider = () => [HP, STRESS];
  ui.zoomProvider = () => 1;
  ui.update(hero, 62);
});
afterEach(() => { ui.destroy(); restoreGraphics(); vi.useRealTimers(); });

const arcs = (): Container => ui.getContainer().getChildByLabel('resourceArcs')!;
const bars = (): Container => ui.getContainer().children[0]!.children.find((child) => child.zIndex === 10)!;
const name = (): Text => ui.getContainer().children[0]!.children.find((child): child is Text => child instanceof Text)!;
const settle = (): void => { vi.advanceTimersByTime(1000); };
/** How much of the arcs and of the bars shows. */
const shown = (): [number, number] => [arcs().visible ? arcs().alpha : 0, bars().alpha];

describe('the bars of a token with another right below it', () => {
  it('go to its ring and come back, the ones out as the others come up, and take the name along', () => {
    expect(shown()).toEqual([0, 1]);
    ui.setCrowded(true);
    vi.advanceTimersByTime(60);
    const [onRing, below] = shown();
    expect(onRing).toBeGreaterThan(0);
    expect(onRing + below).toBeCloseTo(1);
    settle();
    expect(shown()).toEqual([1, 0]);
    expect(name().alpha).toBe(0);
    ui.setCrowded(false);
    settle();
    expect(shown()).toEqual([0, 1]);
    expect(name().alpha).toBeGreaterThan(0.5);
  });

  it('are on the panel once the pointer rests on it, and on the ring again after', () => {
    ui.setCrowded(true);
    settle();
    ui.setHoverState(true);
    settle();
    expect(shown()).toEqual([0, 1]);
    ui.setHoverState(false);
    settle();
    expect(shown()).toEqual([1, 0]);
  });

  it('are found under the pointer along the ring in a selection of several, and reach nowhere below the token', () => {
    ui.setCrowded(true);
    ui.setSelectionState(true, false);
    settle();
    expect(ui.getBarsReach()).toBe(0);
    const at = (y: number): string | null => ui.resourceAt(ui.getContainer().toGlobal(new Point(0, y)));
    expect([at(32), at(28), at(45), at(10)]).toEqual(['hp', 'stress', null, null]);
  });

  it('step aside while the token is resized or turned', () => {
    ui.setCrowded(true);
    settle();
    window.dispatchEvent(new CustomEvent('atlas-token-resize-started', { detail: { tokenIds: ['hero'] } }));
    expect(arcs().visible).toBe(false);
  });
});
