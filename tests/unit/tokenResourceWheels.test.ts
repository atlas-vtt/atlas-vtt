// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import 'pixi.js/events';
import { Container, EventBoundary, FederatedPointerEvent, Rectangle, Text, loadEnvironmentExtensions, updateRenderGroupTransforms } from 'pixi.js';
import type { Viewport } from 'pixi-viewport';
import { ResourceBarHitArea } from '../../src/app/pixi/ResourceBarHitArea';
import { TokenControlsUI } from '../../src/app/pixi/TokenControlsUI';
import { TokenUIRenderer } from '../../src/app/pixi/TokenUIRenderer';
import { getTokenRingCenterRadius } from '../../src/app/pixi/token-renderer/tokenRingMetrics';
import { computeTokenPixelSize, RESIZE_HANDLE_SIZE, tokenUIScale } from '../../src/app/pixi/token-renderer/tokenSizing';
import { createViewAtlasStore } from '../../src/app/storeFactory';
import type { Character } from '../../src/app/types';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { stubJsdomGraphics } from '../mocks/jsdomGraphics';
import { AMMO, HP, STR } from '../mocks/resourceFixtures';

const LUCK = { ...AMMO, key: 'luck', name: 'Luck', field: 'luck', color: '#3898ec' };
const DEFINITIONS = [HP, STR, AMMO, LUCK];
const hero: Character = { id: 'hero', kind: 'character', name: '', imagePath: 'hero.png', x: 0, y: 0,
  resources: { hp: { current: 7, max: 10 }, str: { current: 14, max: 14 }, ammo: { current: 4, max: 6 }, luck: { current: 2, max: 5 } } };

let restoreGraphics: () => void;
beforeEach(() => {
  restoreGraphics = stubJsdomGraphics();
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'setTimeout', 'clearTimeout'] });
});
afterEach(() => { restoreGraphics(); vi.useRealTimers(); vi.restoreAllMocks(); });

/** Lets the pointer rest and the panel open: the animations reach their end. */
const settle = (): void => { vi.advanceTimersByTime(1000); };
/** The panel a selected token has below it, in world units from the token's centre. */
function panelOf(ui: TokenUIRenderer): { half: number; top: number; bottom: number } {
  const { box } = ui.getPanel()!;
  const below = ui.getContainer().children[0]!;
  const [scale, y] = [below.scale.x, below.position.y];
  return { half: (box.width / 2) * scale, top: y + box.y * scale, bottom: y + (box.y + box.height) * scale };
}

type Store = ReturnType<typeof createViewAtlasStore>;

/** A token UI on a 70 px grid; with `zoom`, a selected token's UI grows to its constant size on screen. */
function tokenUI({ showResources = true, zoom }: { showResources?: boolean; zoom?: number } = {}): { ui: TokenUIRenderer; store: Store } {
  const { app } = createInMemoryApp({ files: {} });
  const store = createViewAtlasStore(app, `wheels-${Math.random()}`);
  store.setState({ persistenceEnabled: false, grid: { ...store.getState().grid, size: 70 },
    tokenSettings: { ...store.getState().tokenSettings, hiddenResources: showResources ? [] : DEFINITIONS.map(({ key }) => key) } });
  const ui = new TokenUIRenderer(store);
  ui.resourceDefsProvider = () => DEFINITIONS;
  if (zoom !== undefined) ui.zoomProvider = () => zoom;
  return { ui, store };
}
/** The anchor the wheels hang from: past the resize button, on the token's bottom edge. */
const beside = (ui: TokenUIRenderer): Container => ui.getContainer().children[1] as Container;
const wheelsView = (ui: TokenUIRenderer): Container => beside(ui).children[0] as Container;
const MANA = { ...AMMO, key: 'mana', name: 'Mana', field: 'mana', color: '#8b5cf6' };
const GRIT = { ...AMMO, key: 'grit', name: 'Grit', field: 'grit', color: '#84cc16' };
const SIX = [...DEFINITIONS, MANA, GRIT];
const veteran: Character = { ...hero, resources: { ...hero.resources, mana: { current: 3, max: 9 }, grit: { current: 1, max: 2 } } };
/** The anchor of the wheels on the token's left: the mirror of `beside`. */
const leftOf = (ui: TokenUIRenderer): Container => ui.getContainer().children[2] as Container;
const leftSlots = (ui: TokenUIRenderer): ReturnType<TokenUIRenderer['getResourceSlots']> => ui.getResourceSlots().filter((slot) => slot.kind === 'wheel-left');
const wheelSlots = (ui: TokenUIRenderer): ReturnType<TokenUIRenderer['getResourceSlots']> => ui.getResourceSlots().filter((slot) => slot.kind === 'wheel');

describe('resource wheels on a token', () => {
  it('shows two bars at rest and the wheels only while hovered or selected', () => {
    const { ui } = tokenUI();
    try {
      ui.update(hero, 62);
      expect(ui.getResourceSlots().map((slot) => [slot.key, slot.kind])).toEqual([['hp', 'bar'], ['str', 'bar'], ['ammo', 'wheel'], ['luck', 'wheel']]);
      expect(wheelsView(ui).visible).toBe(false);
      ui.setHoverState(true);
      settle();
      expect(wheelsView(ui).visible).toBe(true);
      ui.setHoverState(false);
      settle();
      expect(wheelsView(ui).visible).toBe(false);
      ui.setSelectionState(true);
      settle();
      expect(wheelsView(ui).visible).toBe(true);
    } finally { ui.destroy(); }
  });

  it('leaves the bars and wheels to another layer, their places still to be read, and draws them again after it', () => {
    const { ui } = tokenUI();
    try {
      ui.update(hero, 62);
      const slots = ui.getResourceSlots();
      // The bars' view, among what hangs below the token, and the anchors of the wheels on both sides
      const bars = ui.getContainer().children[0]!.children.find(({ zIndex }) => zIndex === 10)!;
      expect(bars.children).toHaveLength(2);
      const drawn = [bars, ...ui.getContainer().children.slice(1, 3)];
      ui.setResourcesDrawnElsewhere(true);
      ui.update({ ...hero, resources: { ...hero.resources, hp: { current: 1, max: 10 } } }, 62);
      expect(drawn.map(({ renderable }) => renderable)).toEqual([false, false, false]);
      expect(ui.getResourceSlots()).toEqual(slots);
      ui.setResourcesDrawnElsewhere(false);
      expect(drawn.map(({ renderable }) => renderable)).toEqual([true, true, true]);
    } finally { ui.destroy(); }
  });

  it('shows a wheel for a token without bars', () => {
    const { ui } = tokenUI();
    try {
      ui.update({ ...hero, resources: { luck: { current: 2, max: 5 } } }, 62);
      expect(ui.getResourceSlots().map((slot) => [slot.key, slot.kind])).toEqual([['luck', 'wheel']]);
      expect(ui.getContainer().visible).toBe(true);
      ui.setHoverState(true);
      settle();
      expect(wheelsView(ui).visible).toBe(true);
    } finally { ui.destroy(); }
  });

  it.each([1, 1.5, 2.5])('keeps the wheels clear of the resize button on any token size (%s)', (size) => {
    const { ui } = tokenUI();
    try {
      const sprite = computeTokenPixelSize(70, size);
      ui.update({ ...hero, size }, sprite);
      const handleReach = getTokenRingCenterRadius(sprite, 4, 1) + (RESIZE_HANDLE_SIZE / 2) * tokenUIScale(sprite);
      const wheelLeft = beside(ui).position.x + wheelSlots(ui)[0]!.left * beside(ui).scale.x;
      expect(wheelLeft).toBeGreaterThan(handleReach);
    } finally { ui.destroy(); }
  });

  it('shows the wheels players see at rest in the player view, and only those', () => {
    const { ui } = tokenUI({ showResources: false });
    ui.resourceDefsProvider = () => [HP, STR, { ...AMMO, visibleToPlayers: true }, LUCK];
    try {
      ui.update(hero, 62, { showTokenNameplates: false });
      settle();
      // Players can neither hover nor select, so a wheel they see stands there at rest; the map's own switches are the GM's
      expect(wheelSlots(ui).map((slot) => slot.key)).toEqual(['ammo']);
      expect(wheelsView(ui).visible).toBe(true);
      expect(wheelsView(ui).alpha).toBe(1);
      expect(wheelsView(ui).children).toHaveLength(1);
    } finally { ui.destroy(); }
  });

  it('shows no wheel in the player view while players see none', () => {
    const { ui } = tokenUI();
    try {
      ui.update(hero, 62, { showTokenNameplates: false });
      ui.setHoverState(true);
      settle();
      expect(wheelSlots(ui)).toEqual([]);
      expect(wheelsView(ui).children).toHaveLength(0);
    } finally { ui.destroy(); }
  });

  it('shows the GM\'s canvas what players see while it shows their view, and the GM\'s own again after', () => {
    const { ui } = tokenUI({ showResources: false });
    ui.resourceDefsProvider = () => [{ ...HP, visibleToPlayers: true }, STR, { ...AMMO, visibleToPlayers: true }, LUCK];
    try {
      ui.update(hero, 62);
      expect(ui.getResourceSlots()).toEqual([]);
      ui.setPlayersView(true);
      settle();
      expect(ui.getResourceSlots().map((slot) => [slot.key, slot.kind])).toEqual([['hp', 'bar'], ['ammo', 'wheel']]);
      expect(wheelsView(ui).visible).toBe(true);
      ui.setPlayersView(false);
      settle();
      expect(ui.getResourceSlots()).toEqual([]);
    } finally { ui.destroy(); }
  });

  it('keeps the wheels at rest in the GM\'s players\' view through hover and selection', () => {
    const { ui } = tokenUI();
    ui.resourceDefsProvider = () => [HP, STR, { ...AMMO, visibleToPlayers: true }, LUCK];
    try {
      ui.update(hero, 62);
      ui.setPlayersView(true);
      ui.setHoverState(true);
      settle();
      ui.setHoverState(false);
      settle();
      expect(wheelsView(ui).visible).toBe(true);
      ui.setPlayersView(false);
      settle();
      // Back in the GM's view the wheels answer hover again
      expect(wheelsView(ui).visible).toBe(false);
    } finally { ui.destroy(); }
  });

  it('leaves no wheels once the map hides resources', () => {
    const { ui } = tokenUI({ showResources: false });
    try {
      ui.update(hero, 62);
      ui.setSelectionState(true);
      settle();
      expect(ui.getResourceSlots()).toEqual([]);
    } finally { ui.destroy(); }
  });

  it('keeps the wheel slots where they are when a selected token\'s UI grows', () => {
    const { ui } = tokenUI({ zoom: 1 });
    try {
      ui.update(hero, 62);
      const atRest = wheelSlots(ui);
      ui.setSelectionState(true);
      settle();
      expect(beside(ui).scale.x).toBeCloseTo(2.25);
      // The controls are laid out from these slots once, so they must not depend on the scale
      expect(wheelSlots(ui)).toEqual(atRest);
    } finally { ui.destroy(); }
  });

  it.each([2, 1, 0.5])('stands the wheels at the panel\'s sides, centred on it, at zoom %s', (zoom) => {
    const { ui } = tokenUI({ zoom });
    try {
      ui.update({ ...hero, name: 'Gargoyle', showNameplate: true }, 62);
      ui.setSelectionState(true);
      settle();
      const scale = beside(ui).scale.x;
      const { half, top, bottom } = panelOf(ui);
      const [upper, lower] = wheelSlots(ui);
      const inner = beside(ui).position.x + upper!.left * scale;
      expect(inner).toBeGreaterThan(half);
      expect(inner - half).toBeLessThan(4 * scale);
      const middle = beside(ui).position.y + ((upper!.top + lower!.top + lower!.height) / 2) * scale;
      expect(middle).toBeCloseTo((top + bottom) / 2);
    } finally { ui.destroy(); }
  });

  it('keeps the wheels where they are however long the name is: the panel cuts it to its room', () => {
    const { ui } = tokenUI({ zoom: 1 });
    try {
      ui.update({ ...hero, name: 'Orc', showNameplate: true }, 62);
      ui.setSelectionState(true);
      settle();
      const short = beside(ui).position.x;
      ui.update({ ...hero, name: 'Ancient Red Dragon of the Northern Wastes', showNameplate: true }, 62);
      expect(beside(ui).position.x).toBe(short);
      expect(leftOf(ui).position.x).toBeCloseTo(-short);
      const written = ui.getContainer().children[0]!.children.find((child): child is Text => child instanceof Text)!;
      expect(written.text).toMatch(/^Ancient.*\u2026$/);
    } finally { ui.destroy(); }
  });

  it('moves the wheels with the ring when its size setting changes', () => {
    const { ui, store } = tokenUI();
    try {
      ui.update(hero, 62);
      const before = beside(ui).position.x;
      store.setState({ tokenSettings: { ...store.getState().tokenSettings, tokenRingSize: 1.5 } });
      ui.update(hero, 62);
      expect(beside(ui).position.x).toBeGreaterThan(before);
    } finally { ui.destroy(); }
  });

  it('reports how far the bars reach below the token, for the selection frame; the wheels are no part of it', () => {
    const { ui } = tokenUI();
    try {
      ui.update(hero, 62);
      const { box } = (ui.setSelectionState(true), ui.getPanel()!);
      const reach = ui.getBarsReach();
      expect(reach).toBeCloseTo((box.y + box.height) * tokenUIScale(62));
      // One of several has no panel: its bars hang below it as at rest
      ui.setSelectionState(true, false);
      expect(ui.getBarsReach()).toBeLessThan(reach);
      expect(ui.getBarsReach()).toBeCloseTo(2 + 10 + 2 + 10);
      // A token with wheels only has nothing below it for the frame to enclose
      ui.update({ ...hero, resources: { ammo: { current: 4, max: 6 }, luck: { current: 2, max: 5 } } }, 62);
      expect(ui.getBarsReach()).toBe(0);
    } finally { ui.destroy(); }
  });

  it('reports the reach of the selected size at once, not of the size it is still growing from', () => {
    const { ui } = tokenUI({ zoom: 1 });
    try {
      ui.update(hero, 62);
      ui.setSelectionState(true);
      const early = ui.getBarsReach();
      settle();
      expect(early).toBe(ui.getBarsReach());
      expect(early).toBeCloseTo(panelOf(ui).bottom - 62 / 2);
    } finally { ui.destroy(); }
  });

  it('hangs a fifth and sixth resource on the token\'s left, as a mirror of the right side', () => {
    const { ui } = tokenUI({ zoom: 1 });
    ui.resourceDefsProvider = () => SIX;
    try {
      ui.update(veteran, 62);
      expect(ui.getResourceSlots().map((slot) => [slot.key, slot.kind])).toEqual(
        [['hp', 'bar'], ['str', 'bar'], ['ammo', 'wheel'], ['luck', 'wheel'], ['mana', 'wheel-left'], ['grit', 'wheel-left']]);
      expect(leftOf(ui).position.x).toBeCloseTo(-beside(ui).position.x);
      expect(leftOf(ui).position.y).toBeCloseTo(beside(ui).position.y);
      expect((leftOf(ui).children[0] as Container).visible).toBe(false);
      ui.setSelectionState(true);
      settle();
      expect((leftOf(ui).children[0] as Container).visible).toBe(true);
      expect(leftOf(ui).scale.x).toBeCloseTo(beside(ui).scale.x);
      // Outside the panel at the selected size, like the right side
      const scale = leftOf(ui).scale.x;
      for (const slot of leftSlots(ui)) {
        expect(leftOf(ui).position.x + (slot.left + slot.width) * scale).toBeLessThan(-panelOf(ui).half);
      }
    } finally { ui.destroy(); }
  });

  it.each([1, 1.5, 2.5])('keeps the left wheels clear of the left resize button on any token size (%s)', (size) => {
    const { ui } = tokenUI();
    ui.resourceDefsProvider = () => SIX;
    try {
      const sprite = computeTokenPixelSize(70, size);
      ui.update({ ...veteran, size }, sprite);
      const handleReach = getTokenRingCenterRadius(sprite, 4, 1) + (RESIZE_HANDLE_SIZE / 2) * tokenUIScale(sprite);
      const slot = leftSlots(ui)[0]!;
      const wheelRight = leftOf(ui).position.x + (slot.left + slot.width) * leftOf(ui).scale.x;
      expect(wheelRight).toBeLessThan(-handleReach);
    } finally { ui.destroy(); }
  });

  it('puts the controls of a left wheel on it, with its stepper on the outer side', async () => {
    await loadEnvironmentExtensions(false);
    const { ui, store } = tokenUI({ zoom: 1 });
    ui.resourceDefsProvider = () => SIX;
    store.setState({ objects: { ...store.getState().objects, tokens: { hero: veteran } } });
    const canvas = document.body.createEl('canvas');
    const viewport = Object.assign(new Container(), { options: { events: { domElement: canvas } } }) as Viewport;
    const stage = new Container({ isRenderGroup: true });
    stage.addChild(viewport);
    viewport.addChild(ui.getContainer());
    const controls = new TokenControlsUI(viewport, store);
    controls.resourceDefsProvider = () => SIX;
    controls.slotsProvider = () => ui.getResourceSlots();
    controls.anchorsProvider = () => ui.getAnchors();
    controls.panelProvider = () => ui.getPanel();
    ui.onScaleChange = (scale) => controls.setScaleFor('hero', scale);
    try {
      ui.update(veteran, 62);
      controls.show('hero', 0, 0, 62, ui.getUIScale());
      ui.setSelectionState(true);
      settle();
      updateRenderGroupTransforms(stage.renderGroup!, true);

      const everything = (node: Container): Container[] => node.children.flatMap((child) => [child, ...everything(child)]);
      const hits = everything(controls.getContainer()).filter((c): c is ResourceBarHitArea => c instanceof ResourceBarHitArea);
      expect(hits).toHaveLength(6);
      type Rect = { left: number; top: number; width: number; height: number };
      const slotOf = (hit: ResourceBarHitArea): Rect => (hit as unknown as { slot: Rect }).slot;
      (leftOf(ui).children[0] as Container).children.forEach((wheel, index) => {
        const hit = hits[4 + index]!;
        const { left, top, width, height } = slotOf(hit);
        const control = hit.parent!.toGlobal({ x: left + width / 2, y: top + height / 2 });
        const drawn = wheel.getGlobalPosition();
        expect([control.x, control.y].map(Math.round)).toEqual([drawn.x, drawn.y].map(Math.round));
        // Minus and plus follow the click area among its anchor's children; they come to the pointer, left of the wheel, away from the token
        const siblings = hit.parent!.children;
        const [minus, plus] = [siblings[siblings.indexOf(hit) + 1]!, siblings[siblings.indexOf(hit) + 2]!];
        expect([minus.alpha, plus.alpha]).toEqual([0, 0]);
        hit.emit('pointerover', new FederatedPointerEvent(new EventBoundary(stage)));
        settle();
        for (const button of [minus, plus]) {
          expect(button.alpha).toBe(1);
          expect(button.getGlobalPosition().x).toBeLessThan(drawn.x - (width / 2) * leftOf(ui).scale.x);
        }
      });
    } finally { controls.destroy(); ui.destroy(); stage.destroy({ children: true }); }
  });

  it('puts a selected token\'s wheel controls on its wheels and leaves the bars\' buttons their clicks', async () => {
    await loadEnvironmentExtensions(false);
    const { ui, store } = tokenUI({ zoom: 1 });
    store.setState({ objects: { ...store.getState().objects, tokens: { hero } } });
    const canvas = document.body.createEl('canvas');
    const viewport = Object.assign(new Container(), { options: { events: { domElement: canvas } } }) as Viewport;
    viewport.eventMode = 'static';
    viewport.hitArea = new Rectangle(-1000, -1000, 2000, 2000);
    const stage = new Container({ isRenderGroup: true });
    stage.addChild(viewport);
    viewport.addChild(ui.getContainer());
    const controls = new TokenControlsUI(viewport, store);
    controls.resourceDefsProvider = () => DEFINITIONS;
    controls.slotsProvider = () => ui.getResourceSlots();
    controls.anchorsProvider = () => ui.getAnchors();
    controls.panelProvider = () => ui.getPanel();
    ui.onScaleChange = (scale) => controls.setScaleFor('hero', scale);
    try {
      ui.update(hero, 62);
      // As the app does: the controls are shown when the selection changes, before the UI has grown
      controls.show('hero', 0, 0, 62, ui.getUIScale());
      ui.setSelectionState(true);
      settle();
      updateRenderGroupTransforms(stage.renderGroup!, true);

      const everything = (node: Container): Container[] => node.children.flatMap((child) => [child, ...everything(child)]);
      const hits = everything(controls.getContainer()).filter((c): c is ResourceBarHitArea => c instanceof ResourceBarHitArea);
      expect(hits).toHaveLength(4);
      type Rect = { left: number; top: number; width: number; height: number };
      const slotOf = (hit: ResourceBarHitArea): Rect => (hit as unknown as { slot: Rect }).slot;
      wheelsView(ui).children.forEach((wheel, index) => {
        const hit = hits[2 + index]!;
        const { left, top, width, height } = slotOf(hit);
        const control = hit.parent!.toGlobal({ x: left + width / 2, y: top + height / 2 });
        const drawn = wheel.getGlobalPosition();
        expect([control.x, control.y].map(Math.round)).toEqual([drawn.x, drawn.y].map(Math.round));
      });

      // The HP bar's + is the third control of its resource: click area, minus, plus
      const hpPlus = hits[0]!.parent!.children[hits[0]!.parent!.children.indexOf(hits[0]!) + 2]!;
      const at = hpPlus.getGlobalPosition();
      let target = new EventBoundary(stage).hitTest(at.x, at.y);
      while (target && target !== hpPlus && target.parent && target.parent !== hpPlus.parent) target = target.parent;
      expect(target).toBe(hpPlus);
    } finally { controls.destroy(); ui.destroy(); stage.destroy({ children: true }); }
  });
});
