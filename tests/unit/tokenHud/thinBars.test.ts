// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Point, Text, type Container } from 'pixi.js';
import { TokenUIRenderer } from '../../../src/app/pixi/TokenUIRenderer';
import { thinBarSlots } from '../../../src/app/pixi/token-renderer/resources/ThinBars';
import { createViewAtlasStore } from '../../../src/app/storeFactory';
import type { Character } from '../../../src/app/types';
import { createInMemoryApp } from '../../mocks/inMemoryVault';
import { stubJsdomGraphics } from '../../mocks/jsdomGraphics';
import { HP, STRESS } from '../../mocks/resourceFixtures';

const hero: Character = { id: 'hero', kind: 'character', name: 'Mira', showNameplate: true, imagePath: 'hero.png', x: 0, y: 0,
  resources: { hp: { current: 7, max: 10 }, stress: { current: 2, max: 6 } } };

let restoreGraphics: () => void;
let ui: TokenUIRenderer;
let store: ReturnType<typeof createViewAtlasStore>;
beforeEach(() => {
  restoreGraphics = stubJsdomGraphics();
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'setTimeout', 'clearTimeout'] });
  const { app } = createInMemoryApp({ files: {} });
  store = createViewAtlasStore(app, `thin-${Math.random()}`);
  store.setState({ persistenceEnabled: false, grid: { ...store.getState().grid, size: 70 }, objects: { ...store.getState().objects, tokens: { hero } } });
  ui = new TokenUIRenderer(store);
  ui.resourceDefsProvider = () => [HP, STRESS];
  ui.zoomProvider = () => 1;
  ui.update(hero, 62);
});
afterEach(() => { ui.destroy(); restoreGraphics(); vi.useRealTimers(); });

const thin = (): Container => ui.getContainer().getChildByLabel('thinBars')!;
const bars = (): Container => ui.getContainer().children[0]!.children.find((child) => child.zIndex === 10)!;
const name = (): Text => ui.getContainer().children[0]!.children.find((child): child is Text => child instanceof Text)!;
const settle = (): void => { vi.advanceTimersByTime(1000); };
/** How much of the thin bars and of the usual ones shows. */
const shown = (): [number, number] => [thin().visible ? thin().alpha : 0, bars().alpha];

describe('the bars of a token with another right below it', () => {
  it('turn thin and back, the ones out as the others come up, and take the name along', () => {
    expect(shown()).toEqual([0, 1]);
    ui.setCrowded(true, 0);
    vi.advanceTimersByTime(60);
    const [inCell, below] = shown();
    expect(inCell).toBeGreaterThan(0);
    expect(inCell + below).toBeCloseTo(1);
    settle();
    expect(shown()).toEqual([1, 0]);
    expect(name().alpha).toBe(0);
    ui.setCrowded(false, 0);
    settle();
    expect(shown()).toEqual([0, 1]);
    expect(name().alpha).toBeGreaterThan(0.5);
  });

  it('are on the panel once the pointer rests on it, and thin again after', () => {
    ui.setCrowded(true, 0);
    settle();
    ui.setHoverState(true);
    settle();
    expect(shown()).toEqual([0, 1]);
    ui.setHoverState(false);
    settle();
    expect(shown()).toEqual([1, 0]);
  });

  it('are found under the pointer in a selection of several, the nearer one where they touch, and reach nowhere below the token', () => {
    ui.setCrowded(true, 0);
    ui.setSelectionState(true, false);
    settle();
    expect(ui.getBarsReach()).toBe(0);
    const at = (x: number, y: number): string | null => ui.resourceAt(ui.getContainer().toGlobal(new Point(x, y)));
    expect([at(0, 28), at(0, 32), at(0, 35.5)]).toEqual(['hp', 'stress', 'stress']);
    expect([at(0, 40), at(0, 20), at(24, 28)]).toEqual([null, null, null]);
  });

  it('stand where they do whatever ring the token wears, or none', () => {
    ui.setCrowded(true, 0);
    settle();
    const places = (token: Partial<Character>, ringSize: number): unknown => {
      store.setState({ tokenSettings: { ...store.getState().tokenSettings, tokenRingSize: ringSize } });
      ui.update({ ...hero, ...token }, 62);
      return ui.getResourceSlots();
    };
    const usual = places({}, 1);
    expect(usual).toHaveLength(2);
    expect(places({ showRing: false, look: { ring: null } }, 1)).toEqual(usual);
    expect(places({ look: { ring: 'atlas:oak' } }, 1.5)).toEqual(usual);
  });

  it('lie over the conditions of the token below, however the two are piled, and under a token that is read', () => {
    const below = new TokenUIRenderer(store);
    below.setPilePlace(7);
    ui.setPilePlace(3);
    const order = (): number => ui.getContainer().zIndex - below.getContainer().zIndex;
    expect(order()).toBeLessThan(0);
    ui.setCrowded(true, 100);
    expect(order()).toBeGreaterThan(0);
    // The one below has another below it as well
    below.setCrowded(true, 170);
    expect(order()).toBeGreaterThan(0);
    below.setSelectionState(true);
    expect(order()).toBeLessThan(0);
    below.setSelectionState(false);
    ui.setCrowded(false, 100);
    below.setCrowded(false, 170);
    expect(order()).toBeLessThan(0);
    below.destroy();
  });

  it('step aside while the token is resized or turned', () => {
    ui.setCrowded(true, 0);
    settle();
    window.dispatchEvent(new CustomEvent('atlas-token-resize-started', { detail: { tokenIds: ['hero'] } }));
    expect(thin().visible).toBe(false);
  });
});

describe('the place of the thin bars', () => {
  it('is within the token\'s own cell, over no more than a sliver of its art, top to bottom as below a token', () => {
    const [hp, stress] = thinBarSlots(['hp', 'stress'], 62, 4);
    expect(stress!.top + stress!.height).toBeLessThanOrEqual(4);
    expect(hp!.top).toBeGreaterThan(-6);
    expect(hp!.top).toBeLessThan(stress!.top);
    expect(thinBarSlots(['hp'], 62, 4)[0]!.top).toBe(stress!.top);
  });
});
