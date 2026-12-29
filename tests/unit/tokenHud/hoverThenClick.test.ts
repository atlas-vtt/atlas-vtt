// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TokenUIRenderer } from '../../../src/app/pixi/TokenUIRenderer';
import { createViewAtlasStore } from '../../../src/app/storeFactory';
import type { Character } from '../../../src/app/types';
import { createInMemoryApp } from '../../mocks/inMemoryVault';
import { stubJsdomGraphics } from '../../mocks/jsdomGraphics';
import { AMMO, HP, STRESS } from '../../mocks/resourceFixtures';

const hero: Character = { id: 'hero', kind: 'character', name: 'Mira', showNameplate: true, imagePath: 'hero.png', x: 0, y: 0, size: 1, rotation: 0,
  resources: { hp: { current: 27, max: 38 }, stress: { current: 3, max: 6 } } };
const ZOOM = 0.5;

let restoreGraphics: () => void;
let ui: TokenUIRenderer;
beforeEach(() => {
  restoreGraphics = stubJsdomGraphics();
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'setTimeout', 'clearTimeout'] });
  ui = new TokenUIRenderer(createViewAtlasStore(createInMemoryApp({ files: {} }).app, 'hover-then-click'));
  ui.resourceDefsProvider = () => [HP, STRESS];
  ui.zoomProvider = () => ZOOM;
  ui.update(hero, 62);
});
afterEach(() => { ui.destroy(); restoreGraphics(); vi.useRealTimers(); });

/** The size the bars have at every frame of the next `ms`. */
function sizes(ms: number): number[] {
  return Array.from({ length: Math.ceil(ms / 16) }, () => {
    vi.advanceTimersByTime(16);
    return ui.getUIScale();
  });
}
const hover = (): number => {
  ui.setHoverState(true);
  return sizes(600).at(-1)!;
};

describe('a token that is hovered and then clicked', () => {
  it.each([20, 400])('keeps its panel open and still through a press of %d ms, and gets its buttons with the selection', (press) => {
    const resting = ui.getUIScale();
    const open = hover();
    expect(open).toBeGreaterThan(resting);
    expect(ui.getAnchors().open).toBe(0);
    const at = ui.getAnchors().below.y;
    ui.setHeld(true, false);
    const seen = sizes(press);
    ui.setHeld(false, false);
    ui.setSelectionState(true);
    seen.push(...sizes(600));
    expect(new Set(seen)).toEqual(new Set([open]));
    expect(ui.getAnchors()).toMatchObject({ open: 1, below: { y: at } });
  });

  it('opens no panel under a press that came before it, which may begin a drag, but once the pointer is up', () => {
    const resting = ui.getUIScale();
    ui.setHoverState(true);
    ui.setHeld(true, false);
    expect(new Set(sizes(600))).toEqual(new Set([resting]));
    ui.setHeld(false, false);
    ui.setSelectionState(true);
    expect(sizes(600).at(-1)).toBeGreaterThan(resting);
  });

  it('puts the panel away once the press becomes a drag', () => {
    const resting = ui.getUIScale();
    hover();
    ui.setHeld(true, false);
    ui.setHeld(true, true);
    expect(sizes(600).at(-1)).toBeCloseTo(resting);
  });

  it('keeps the panel for the pointer that is still there as the token is deselected, without the buttons', () => {
    const open = hover();
    ui.setSelectionState(true);
    sizes(600);
    ui.setSelectionState(false);
    expect(new Set(sizes(600))).toEqual(new Set([open]));
    expect(ui.getAnchors().open).toBe(0);
  });

  it.each<[string, () => void, () => void]>([
    ['hovered', () => ui.setHoverState(true), () => ui.setHoverState(false)],
    ['selected', () => ui.setSelectionState(true), () => ui.setSelectionState(false)],
  ])('has its round gauges come up and go out beside the panel, without travelling, as it is %s', (_, begin, end) => {
    ui.resourceDefsProvider = () => [HP, STRESS, AMMO];
    ui.update({ ...hero, resources: { ...hero.resources, ammo: { current: 4, max: 6 } } }, 62);
    const column = ui.getContainer().getChildByLabel('wheelsRight', true)!;
    const places = new Set<string>();
    const alphas: number[] = [];
    const watch = (): void => {
      for (let passed = 0; passed < 600; passed += 16) {
        vi.advanceTimersByTime(16);
        if (!column.visible) continue;
        const { right, wheelScale } = ui.getAnchors();
        places.add([right.x, right.y, wheelScale].map((value) => value.toFixed(4)).join());
        alphas.push(column.alpha);
      }
    };
    begin();
    watch();
    end();
    watch();
    expect(alphas.filter((alpha) => alpha > 0 && alpha < 1).length).toBeGreaterThan(4);
    expect([places.size, column.visible]).toEqual([1, false]);
  });

  it('takes its round gauges along, a little at a time, as the open panel widens for the buttons', () => {
    ui.resourceDefsProvider = () => [HP, STRESS, AMMO];
    ui.update({ ...hero, resources: { ...hero.resources, ammo: { current: 4, max: 6 } } }, 62);
    hover();
    const from = ui.getAnchors().right.x;
    ui.setSelectionState(true);
    const xs = Array.from({ length: 30 }, () => { vi.advanceTimersByTime(16); return ui.getAnchors().right.x; });
    expect(new Set(xs).size).toBeGreaterThan(5);
    expect([from, ...xs]).toEqual([...xs, from].sort((a, b) => a - b));
  });
});
