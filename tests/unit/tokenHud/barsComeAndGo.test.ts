// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Container, Graphics } from 'pixi.js';
import type { Viewport } from 'pixi-viewport';
import type { TokenGroupContainer } from '../../../src/app/pixi/token-renderer/types';
import { UIManager } from '../../../src/app/pixi/token-renderer/UIManager';
import { createViewAtlasStore } from '../../../src/app/storeFactory';
import type { Character } from '../../../src/app/types';
import { createInMemoryApp } from '../../mocks/inMemoryVault';
import { stubJsdomGraphics } from '../../mocks/jsdomGraphics';
import { HP } from '../../mocks/resourceFixtures';

const hero = (id: string, x: number, y: number): Character => ({ id, kind: 'character', name: id, showNameplate: true, imagePath: 'a.png', x, y, size: 1, rotation: 0, resources: { hp: { current: 9, max: 20 } } });
const bare = (token: Character): Character => ({ ...token, resources: {} });

let restoreGraphics: () => void;
beforeEach(() => { restoreGraphics = stubJsdomGraphics(); vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'setTimeout', 'clearTimeout'] }); });
afterEach(() => { restoreGraphics(); vi.useRealTimers(); });

/** A map with a token and another right below it, whose panel would lie on that one's face. */
function table(first: Character): { manager: UIManager; show: (token: Character) => void; done: () => void } {
  const { app } = createInMemoryApp({ files: {} });
  const store = createViewAtlasStore(app, 'bars-come');
  const tokens: Record<string, Character> = { hero: first, below: hero('below', 300, 380) };
  store.setState({ persistenceEnabled: false, objects: { ...store.getState().objects, tokens } });
  const viewport = Object.assign(new Container(), { left: 0, top: 0, right: 900, bottom: 900, screenWidth: 900, screenHeight: 900, options: { events: { domElement: document.body.createEl('canvas') } } });
  const manager = new UIManager(viewport as unknown as Viewport, store, 'bars-come');
  manager.resourceDefsProvider = () => [HP];
  const groups = new Map(Object.values(tokens).map((token) => {
    const group = Object.assign(new Container(), { tokenId: token.id, tokenSize: 62 });
    group.addChild(Object.assign(new Graphics(), { label: 'tokenSprite' }));
    group.position.set(token.x, token.y);
    return [token.id, group as unknown as TokenGroupContainer];
  }));
  manager.setTokenSpriteProvider((id) => groups.get(id) ?? null);
  manager.tokensTouching = () => [...groups.keys()];
  for (const token of Object.values(tokens)) manager.createTokenUI(token.id, groups.get(token.id)!, token);
  const show = (token: Character): void => {
    store.setState({ objects: { ...store.getState().objects, tokens: { ...store.getState().objects.tokens, [token.id]: token } } });
    manager.updateTokenUI(token.id, token);
    vi.advanceTimersByTime(1_000);
  };
  store.getState().setSelection(['hero']);
  vi.advanceTimersByTime(1_000);
  return { manager, show, done: () => manager.destroyAll() };
}
/** How far the panel of the selected token stands from its place right under it. */
const moved = (manager: UIManager): number => { const { x, y } = manager.getTokenUIs().hero!.getAnchors().below; return Math.hypot(x, y - 31); };

describe('the panel of a selected token whose bars come or go', () => {
  it('finds its place among the tokens around as one that had them when it was selected', () => {
    const had = table(hero('hero', 300, 300));
    const place = moved(had.manager);
    had.done();
    expect(place).toBeGreaterThan(20);
    const got = table(bare(hero('hero', 300, 300)));
    got.show(hero('hero', 300, 300));
    expect(moved(got.manager)).toBeCloseTo(place);
    expect(got.manager.getControlsUI()!.getContainer().visible).toBe(true);
    got.done();
  });

  it('has those it covered come back once its bars are gone', () => {
    const { manager, show, done } = table(hero('hero', 300, 300));
    const below = manager.getTokenUIs().below!;
    const aside = vi.spyOn(below, 'setAside');
    const closed = vi.fn();
    const ui = manager.getTokenUIs().hero!;
    const real = ui.onPanelClosed;
    ui.onPanelClosed = () => { closed(); real?.(); };
    show(bare(hero('hero', 300, 300)));
    expect(closed).toHaveBeenCalledTimes(1);
    expect(aside.mock.lastCall?.[0] ?? false).toBe(false);
    expect(manager.getControlsUI()!.getContainer().visible).toBe(false);
    done();
  });
});
