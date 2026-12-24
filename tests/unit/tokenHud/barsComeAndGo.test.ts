// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Container, Graphics, Text } from 'pixi.js';
import type { Viewport } from 'pixi-viewport';
import type { TokenGroupContainer } from '../../../src/app/pixi/token-renderer/types';
import { MapButton } from '../../../src/app/pixi/MapButton';
import { UIManager } from '../../../src/app/pixi/token-renderer/UIManager';
import { createViewAtlasStore } from '../../../src/app/storeFactory';
import type { Character } from '../../../src/app/types';
import { createInMemoryApp } from '../../mocks/inMemoryVault';
import { stubJsdomGraphics } from '../../mocks/jsdomGraphics';
import { AMMO, HP, STR } from '../../mocks/resourceFixtures';

const hero = (id: string, x: number, y: number): Character => ({ id, kind: 'character', name: id, showNameplate: true, imagePath: 'a.png', x, y, size: 1, rotation: 0, resources: { hp: { current: 9, max: 20 } } });
const bare = (token: Character): Character => ({ ...token, resources: {} });
const value = { current: 3, max: 6 };
/** The token with just these resources: `hp` and `str` are bars, `ammo` a wheel. */
const holding = (...keys: ('hp' | 'str' | 'ammo')[]): Character => ({ ...hero('hero', 300, 300), resources: Object.fromEntries(keys.map((key) => [key, value])) });

let restoreGraphics: () => void;
beforeEach(() => { restoreGraphics = stubJsdomGraphics(); vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'setTimeout', 'clearTimeout'] }); });
afterEach(() => { restoreGraphics(); vi.useRealTimers(); });

/** A map with a token and another beside or right below it, on whose face its panel would lie. */
function table(first: Character, x = 300, y = 380): { manager: UIManager; show: (token: Character) => void; select: (...ids: string[]) => void; done: () => void } {
  const { app } = createInMemoryApp({ files: {} });
  const store = createViewAtlasStore(app, 'bars-come');
  const tokens: Record<string, Character> = { hero: first, below: hero('below', x, y) };
  store.setState({ persistenceEnabled: false, objects: { ...store.getState().objects, tokens } });
  const viewport = Object.assign(new Container(), { left: 0, top: 0, right: 900, bottom: 900, screenWidth: 900, screenHeight: 900, options: { events: { domElement: document.body.createEl('canvas') } } });
  const manager = new UIManager(viewport as unknown as Viewport, store, 'bars-come');
  manager.resourceDefsProvider = () => [{ ...HP, slot: 0 }, { ...STR, slot: 1 }, { ...AMMO, slot: 2 }];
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
  const select = (...ids: string[]): void => { store.getState().setSelection(ids); vi.advanceTimersByTime(1_000); };
  select('hero');
  return { manager, show, select, done: () => manager.destroyAll() };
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

  it('leaves the name and the wheels at the token once its bars are gone', () => {
    const { manager, show, done } = table(holding('hp', 'ammo'));
    expect(moved(manager)).toBeGreaterThan(20);
    show(holding('ammo'));
    expect(moved(manager)).toBeCloseTo(0);
    done();
  });

  it('leaves them at the token also where the bars went while it was not selected', () => {
    const { manager, show, select, done } = table(holding('hp', 'ammo'));
    select();
    show(holding('ammo'));
    select('hero');
    expect(moved(manager)).toBeCloseTo(0);
    done();
  });

  it.each([[['hp'], ['hp', 'str'], [300, 380]], [['hp'], ['hp', 'ammo'], [400, 380]]] as const)('stands clear of the others with a gauge more: %j, then %j', (first, then, [x, y]) => {
    const had = table(holding(...then), x, y);
    const place = moved(had.manager);
    had.done();
    const got = table(holding(...first), x, y);
    expect(moved(got.manager)).not.toBeCloseTo(place);
    got.show(holding(...then));
    expect(moved(got.manager)).toBeCloseTo(place);
    got.done();
  });

  it('keeps the name on show that is being written as a value changes', () => {
    const { manager, show, done } = table(holding('hp'));
    const ui = manager.getTokenUIs().hero!;
    const written = (): string[] => {
      const texts = (view: Container): string[] => (view.visible ? [...(view instanceof Text ? [view.text] : []), ...view.children.flatMap((child) => texts(child as Container))] : []);
      return texts(ui.getContainer());
    };
    ui.startNameEdit();
    const input = document.querySelector('input')!;
    input.value = 'Ana';
    input.dispatchEvent(new Event('input'));
    expect(written()).toContain('Ana');
    show({ ...holding('hp'), resources: { hp: { current: 1, max: 6 } } });
    expect(written()).toContain('Ana');
    done();
  });

  it.each([[['ammo'], ['hp', 'ammo']], [['hp', 'ammo'], ['ammo']], [['hp'], ['hp', 'str']], [['hp', 'str'], ['str']]] as const)('has the buttons of what it holds: %j, then %j', (first, then) => {
    /** Every button on show, by its place under the controls. */
    const buttons = (manager: UIManager): number => {
      const count = (view: Container): number => (view.visible ? (view instanceof MapButton ? 1 : 0) + view.children.reduce((sum, child) => sum + count(child as Container), 0) : 0);
      return count(manager.getControlsUI()!.getContainer());
    };
    const wanted = table(holding(...then));
    const full = buttons(wanted.manager);
    wanted.done();
    const { manager, show, done } = table(holding(...first));
    expect(buttons(manager)).not.toBe(full);
    show(holding(...then));
    expect(buttons(manager)).toBe(full);
    done();
  });
});
