// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Container, Text } from 'pixi.js';
import { tellCanvasTheme } from '../../../src/app/pixi/utils/canvasBadgeColors';
import { TokenHudLayer, type PlayersMayRead } from '../../../src/app/pixi/token-renderer/hud/TokenHudLayer';
import { createViewAtlasStore } from '../../../src/app/storeFactory';
import type { Character } from '../../../src/app/types';
import { createInMemoryApp } from '../../mocks/inMemoryVault';
import { stubJsdomGraphics } from '../../mocks/jsdomGraphics';
import { HP, STRESS } from '../../mocks/resourceFixtures';

const token = (id: string, x: number, y: number): Character => ({ id, kind: 'character', name: `The ${id} of the Moor`, showNameplate: true, imagePath: 'a.png', x, y,
  resources: { hp: { current: 7, max: 10 }, stress: { current: 2, max: 6 } } });
const PLAYERS: PlayersMayRead = { showTokenNameplates: true };

let restoreGraphics: () => void;
let layer: TokenHudLayer;
beforeEach(() => {
  restoreGraphics = stubJsdomGraphics();
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'setTimeout', 'clearTimeout'] });
  const store = createViewAtlasStore(createInMemoryApp({ files: {} }).app, `layer-${Math.random()}`);
  store.setState({ persistenceEnabled: false, grid: { ...store.getState().grid, size: 70 } });
  layer = new TokenHudLayer(new Container(), {
    store, ticker: null, zoom: () => 1, resources: () => [HP, STRESS].map((definition) => ({ ...definition, visibleToPlayers: true })), conditions: () => [], measurement: () => null, finger: () => false, standsOver: () => false,
  });
});
afterEach(() => { layer.destroy(); restoreGraphics(); vi.useRealTimers(); });

const settle = (): void => { vi.advanceTimersByTime(1000); };
function put(tokens: readonly Character[], players: PlayersMayRead): void {
  for (const one of tokens) { layer.draw(one, 62, players); layer.place(one.id, one.x, one.y); }
  settle();
}
/** How much of a token's thin bars, and of its usual ones, shows. */
function bars(id: string): [thin: number, usual: number] {
  const container = layer.of(id)!.getContainer();
  const thin = container.getChildByLabel('thinBars')!;
  return [thin.visible ? thin.alpha : 0, container.children[0]!.children.find((child) => child.zIndex === 10)!.alpha];
}
const COLUMN = [token('upper', 0, 0), token('lower', 0, 70)];

describe('a view\'s layer of token HUDs', () => {
  it.each([['the GM', null], ['players', PLAYERS]])('has the bars of a token with another right below thin for %s', (_, players) => {
    put(COLUMN, players);
    expect(bars('upper')).toEqual([1, 0]);
    expect(bars('lower')).toEqual([0, 1]);
    layer.place('lower', 300, 70);
    settle();
    expect(bars('upper')).toEqual([0, 1]);
  });

  it('gives no way to a token its viewer does not see: that would tell of it', () => {
    layer.show('lower', false);
    put(COLUMN, PLAYERS);
    expect(bars('upper')).toEqual([0, 1]);
    layer.show('lower', true);
    settle();
    expect(bars('upper')).toEqual([1, 0]);
  });

  it('opens the panel under the GM\'s pointer, and for players shows the name and the usual bars alone', () => {
    put(COLUMN, null);
    layer.point('upper');
    settle();
    expect(layer.of('upper')!.getContainer().getChildByLabel('hudPanel', true)!.visible).toBe(true);
    layer.point(null);
    put(COLUMN, PLAYERS);
    layer.point('upper');
    settle();
    expect(bars('upper')).toEqual([0, 1]);
    expect(layer.of('upper')!.getContainer().getChildByLabel('hudPanel', true)!.visible).toBe(false);
    expect(layer.of('upper')!.getContainer().getChildByLabel('barNumbers', true)!.alpha).toBe(0);
    layer.point(null);
    settle();
    expect(bars('upper')).toEqual([1, 0]);
  });

  it('names a stack once, by the token on top, and the one below under the pointer', () => {
    const nameOf = (id: string): number => (layer.of(id)!.getContainer().children[0]!.children.find((child) => child instanceof Text) as Text).alpha;
    const stack = [token('below', 0, 0), token('top', 6, 0)];
    layer.pile('below', 1);
    layer.pile('top', 2);
    put(stack, PLAYERS);
    expect([nameOf('below'), nameOf('top') > 0.5]).toEqual([0, true]);
    layer.point('below');
    settle();
    expect(nameOf('below')).toBeGreaterThan(0.5);
    layer.point(null);
    layer.pile('below', 3);
    settle();
    expect([nameOf('below') > 0.5, nameOf('top')]).toEqual([true, 0]);
    layer.place('top', 70, 0);
    settle();
    expect(nameOf('top')).toBeGreaterThan(0.5);
  });

  it('draws for whom it drew before as the theme changes: players are shown nothing more', () => {
    layer.draw(COLUMN[0]!, 62, { showTokenNameplates: false });
    settle();
    const name = (): string => (layer.of('upper')!.getContainer().children[0]!.children.find((child) => child instanceof Text) as Text).text;
    expect(name()).toBe('');
    tellCanvasTheme({ dark: false, square: true, face: 0xffffff, ink: 0x222222, mono: 0, accent: 0xff0000 });
    expect(name()).toBe('');
    layer.draw(COLUMN[0]!, 62, PLAYERS);
    expect(name()).toMatch(/^The upper/);
    tellCanvasTheme(null);
    expect(name()).toMatch(/^The upper/);
  });

  it('keeps what it was told of a token that has no HUD yet, and forgets it with the token', () => {
    layer.pile('late', 9);
    layer.show('late', false);
    layer.point('late');
    put([token('late', 0, 0)], PLAYERS);
    const ui = layer.of('late')!;
    expect(ui.getContainer().visible).toBe(false);
    expect(ui.getContainer().zIndex).toBeGreaterThanOrEqual(9);
    layer.remove('late');
    expect(layer.ids).toEqual([]);
    put([token('late', 0, 0)], PLAYERS);
    expect(layer.of('late')!.getContainer().visible).toBe(true);
    expect(layer.of('late')!.getContainer().zIndex).toBe(0);
  });
});
