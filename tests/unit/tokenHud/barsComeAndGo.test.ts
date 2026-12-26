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

/** A map with a token and another beside or right below it, on whose face its panel lies. */
function table(first: Character, x = 300, y = 380): { manager: UIManager; show: (token: Character) => void; select: (...ids: string[]) => void; zoomTo: (zoom: number) => void; done: () => void } {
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
  viewport.addChild(Object.assign(new Container(), { label: 'tokenContainer' })).addChild(...groups.values());
  manager.setTokenSpriteProvider((id) => groups.get(id) ?? null);
  manager.tokensTouching = () => [...groups.keys()];
  for (const token of Object.values(tokens)) manager.createTokenUI(token.id, groups.get(token.id)!, token);
  const show = (token: Character): void => {
    store.setState({ objects: { ...store.getState().objects, tokens: { ...store.getState().objects.tokens, [token.id]: token } } });
    manager.updateTokenUI(token.id, token);
    vi.advanceTimersByTime(1_000);
  };
  const select = (...ids: string[]): void => { store.getState().setSelection(ids); vi.advanceTimersByTime(1_000); };
  /** As a wheel's scroll does, view and all: the view keeps its middle. */
  const zoomTo = (zoom: number): void => {
    viewport.scale.set(zoom);
    Object.assign(viewport, { left: 450 - 450 / zoom, right: 450 + 450 / zoom, top: 450 - 450 / zoom, bottom: 450 + 450 / zoom });
    for (const event of ['zoomed', 'zoomed-end']) viewport.emit(event as never);
    vi.advanceTimersByTime(1_000);
  };
  select('hero');
  return { manager, show, select, zoomTo, done: () => manager.destroyAll() };
}
/** How far the panel of the selected token stands from its place right under it. */
const moved = (manager: UIManager): number => { const { x, y } = manager.getTokenUIs().hero!.getAnchors().below; return Math.hypot(x, y - 31); };

/** The token at the lower end of the view, where its panel has no room under it. */
const low = (token: Character): Character => ({ ...token, y: 820 });

describe('the place of a selected token\'s panel', () => {
  it('is right under its token, whoever stands there, and stays that through every zoom', () => {
    const { manager, zoomTo, done } = table(hero('hero', 300, 300));
    expect(moved(manager)).toBeCloseTo(0);
    for (const zoom of [0.4, 0.7, 1.4, 3, 1]) {
      zoomTo(zoom);
      expect(moved(manager)).toBeCloseTo(0);
    }
    done();
  });

  it('is over a token at the lower end of the view, and stays on that side while the map zooms', () => {
    const { manager, zoomTo, done } = table(low(hero('hero', 300, 300)));
    const over = (): boolean => manager.getTokenUIs().hero!.getAnchors().below.y < 0;
    expect(over()).toBe(true);
    for (const zoom of [0.5, 2, 1]) {
      zoomTo(zoom);
      expect(over()).toBe(true);
    }
    done();
  });
});

describe('the panel of a selected token whose bars come or go', () => {
  it('stands where that of one stands that had them when it was selected, with its buttons', () => {
    const had = table(low(hero('hero', 300, 300)));
    const place = moved(had.manager);
    had.done();
    expect(place).toBeGreaterThan(20);
    const got = table(bare(low(hero('hero', 300, 300))));
    got.show(low(hero('hero', 300, 300)));
    expect(moved(got.manager)).toBeCloseTo(place);
    expect(got.manager.getControlsUI()!.getContainer().visible).toBe(true);
    got.show(bare(low(hero('hero', 300, 300))));
    expect(got.manager.getControlsUI()!.getContainer().visible).toBe(false);
    got.done();
  });

  it('leaves the name and the wheels at the token once its bars are gone', () => {
    const { manager, show, done } = table(low(holding('hp', 'ammo')));
    expect(moved(manager)).toBeGreaterThan(20);
    show(low(holding('ammo')));
    expect(moved(manager)).toBeCloseTo(0);
    done();
  });

  it('leaves them at the token also where the bars went while it was not selected', () => {
    const { manager, show, select, done } = table(low(holding('hp', 'ammo')));
    select();
    show(low(holding('ammo')));
    select('hero');
    expect(moved(manager)).toBeCloseTo(0);
    done();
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

describe('the handles of a selected token', () => {
  it('make room for the conditions it gets, all alike, tell of it once, and come back as they go', () => {
    const { manager, show, done } = table(hero('hero', 300, 300));
    const told = vi.fn();
    manager.onSelectionUIChange = told;
    const reach = (): number[] => [...manager.getRotationUI()!.getHandles(), ...manager.getResizeUI()!.getHandles()].map(({ x, y }) => Math.round(Math.hypot(x, y) * 100) / 100);
    const usual = reach();
    show({ ...hero('hero', 300, 300), conditions: ['a', 'b', 'c'] });
    expect(new Set(reach()).size).toBe(1);
    expect(reach()[0]).toBeGreaterThan(usual[0]! + 5);
    expect(told).toHaveBeenCalledOnce();
    show({ ...hero('hero', 300, 300), resources: { hp: { current: 4, max: 20 } }, conditions: ['a', 'b', 'c'] });
    expect(told).toHaveBeenCalledOnce();
    show(hero('hero', 300, 300));
    expect(reach()).toEqual(usual);
    done();
  });
});
