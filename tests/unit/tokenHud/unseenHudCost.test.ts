// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Container, Graphics, Text, Ticker, updateRenderGroupTransforms, type Renderer } from 'pixi.js';
import type { Viewport } from 'pixi-viewport';
import { BarNumbers } from '../../../src/app/pixi/token-renderer/resources/BarNumbers';
import { UIManager } from '../../../src/app/pixi/token-renderer/UIManager';
import type { TokenGroupContainer } from '../../../src/app/pixi/token-renderer/types';
import { computeTokenPixelSize } from '../../../src/app/pixi/token-renderer/tokenSizing';
import type { LayerVisibility } from '../../../src/app/pixi/playerSafeFrame';
import { createViewAtlasStore } from '../../../src/app/storeFactory';
import type { ResourceDefinition } from '../../../src/app/resources/resourceTypes';
import { resolveMeasurementSettings } from '../../../src/app/grid/measurementFormat';
import { playersHudReach } from '../../../src/app/pixi/token-renderer/hud/playersHudReach';
import type { Character } from '../../../src/app/types';
import type { Box } from '../../../src/app/vision/polygonBounds';
import { captureWithLayerVisibility } from '../../helpers/layerCapture';
import { createInMemoryApp } from '../../mocks/inMemoryVault';
import { stubJsdomGraphics } from '../../mocks/jsdomGraphics';
import { HP } from '../../mocks/resourceFixtures';

const TOKENS = 200;
const CELL = 70;
const SIZE = computeTokenPixelSize(CELL, 1);

let restoreGraphics: () => void;
let stage: Container;
let ui: UIManager;
let ticker: Ticker;
let store: ReturnType<typeof createViewAtlasStore>;
let groups: Map<string, Container & { tokenId: string; tokenSize: number }>;

/** What PixiJS hands its pipes of `layer` as it builds a render's instructions, after its pass over the transforms: what the GPU then draws. */
function drawnIn(layer: Container): Container[] {
  const drawn: Container[] = [];
  const pipe = { addRenderable: (part: Container) => drawn.push(part), push: () => undefined, pop: () => undefined, pushBlendMode: () => undefined, popBlendMode: () => undefined };
  const renderer = { renderPipes: new Proxy({}, { get: () => pipe }) } as unknown as Renderer;
  updateRenderGroupTransforms(stage.renderGroup!, true);
  if (layer.renderGroup) layer.collectRenderablesWithEffects({} as never, renderer, null);
  else layer.collectRenderables({} as never, renderer, null);
  return drawn;
}
function within(part: Container, root: Container): boolean {
  for (let at: Container | null = part; at; at = at.parent) if (at === root) return true;
  return false;
}
/** Whether a part shows: its alpha and that of everything it lies in above 0. */
function seen(part: Container): boolean {
  for (let at: Container | null = part; at; at = at.parent) if (at.alpha <= 0) return false;
  return true;
}
const numbers = (parts: Container[]): Container[] => parts.filter((part) => part instanceof Text && part.parent?.parent instanceof BarNumbers);

/** What a players' frame of `frame` in the world (all of it without) draws of the HUDs, its layers shown as the player window's capture shows them. */
function playersFrame(frame: Box | null = null): Container[] {
  const layers: LayerVisibility[] = ui.getPlayerViewLayers({ showTokenNameplates: true }, () => true, frame);
  const layer = layers.find(({ visible, layer: shown }) => visible && shown !== ui.getUIContainer())!.layer;
  let drawn: Container[] = [];
  captureWithLayerVisibility(layers, () => undefined, () => { drawn = drawnIn(layer); });
  return drawn;
}

beforeEach(() => {
  restoreGraphics = stubJsdomGraphics();
  vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() } as unknown as MediaQueryList);
  store = createViewAtlasStore(createInMemoryApp({ files: {} }).app, `unseen-hud-${Math.random()}`);
  const tokens: Record<string, Character> = {};
  for (let i = 0; i < TOKENS; i++) {
    const id = `t${i}`;
    tokens[id] = { id, kind: 'character', name: `Goblin ${i}`, showNameplate: true, imagePath: '', x: (i % 20) * 3 * CELL, y: Math.floor(i / 20) * 3 * CELL, size: 1, resources: { hp: { current: i % 10, max: 10 } } };
  }
  store.setState({ persistenceEnabled: false, grid: { ...store.getState().grid, size: CELL }, objects: { ...store.getState().objects, tokens } });
  ticker = new Ticker();
  ticker.autoStart = false;
  stage = new Container({ isRenderGroup: true });
  const viewport = stage.addChild(Object.assign(new Container(), { options: { ticker } }));
  ui = new UIManager(viewport as unknown as Viewport, store, 'unseen-hud');
  ui.resourceDefsProvider = () => [{ ...HP, visibleToPlayers: true }];
  groups = new Map(Object.values(tokens).map(({ id, x, y }) => [id, Object.assign(new Container({ x, y }), { tokenId: id, tokenSize: SIZE })]));
  ui.setTokenSpriteProvider((id) => (groups.get(id) ?? null) as unknown as TokenGroupContainer | null);
  for (const token of Object.values(tokens)) ui.createTokenUI(token.id, groups.get(token.id) as unknown as TokenGroupContainer, token);
});
afterEach(() => { ui.destroyAll(); ticker.destroy(); stage.destroy({ children: true }); restoreGraphics(); vi.restoreAllMocks(); });

describe(`the HUDs of ${TOKENS} resting tokens, the numbers of their bars faded out`, () => {
  it('draw none of the numbers, on the GM\'s map and in the players\' frame', () => {
    expect(drawnIn(ui.getUIContainer()).length).toBeGreaterThan(TOKENS * 5);
    expect(numbers(drawnIn(ui.getUIContainer())).filter((part) => !seen(part)).length).toBe(0);
    expect(numbers(playersFrame()).filter((part) => !seen(part)).length).toBe(0);
  });

  it('draw the numbers of the selected token, and only those', () => {
    store.setState({ selectedIds: ['t7'] });
    const shown = numbers(drawnIn(ui.getUIContainer()));
    expect(shown.length).toBeGreaterThan(0);
    expect(shown.filter((part) => !seen(part) || !within(part, ui.getTokenUI('t7')!.getContainer()))).toEqual([]);
  });

  it('place no number anew while the tokens rest, frame after frame, on the GM\'s map or in the players\' frame', () => {
    playersFrame();
    const place = vi.spyOn(BarNumbers.prototype, 'place');
    for (let frame = 1; frame <= 60; frame++) {
      ticker.update(frame * 16);
      playersFrame();
    }
    expect(place).not.toHaveBeenCalled();
  });

  it('draw nothing in the players\' frame of the tokens out of view, and all of it again once they come back', () => {
    const away = { minX: -5000, minY: -5000, maxX: -4000, maxY: -4000 };
    const inView = playersFrame(away).length;
    for (const group of groups.values()) group.renderable = false;
    expect(playersFrame(away).length).toBe(0);
    for (const group of groups.values()) group.renderable = true;
    expect(playersFrame(away).length).toBe(inView);
  });

  it('are never measured for the players\' frame, zoomed or not', () => {
    for (const group of groups.values()) group.renderable = false;
    playersFrame();
    const measured = vi.spyOn(Container.prototype, 'getLocalBounds');
    for (const scale of [1, 1.1, 1.2]) {
      ui.playerUIFor(scale);
      playersFrame({ minX: 0, minY: 0, maxX: 300, maxY: 300 });
    }
    expect(measured).not.toHaveBeenCalled();
  });

  it('show in a players\' frame they reach into as they are now, whatever changed while they were out of view', () => {
    for (const group of groups.values()) group.renderable = false;
    const beside = { minX: SIZE / 2 + 2, minY: -SIZE / 2, maxX: SIZE / 2 + 20, maxY: SIZE / 2 };
    const wheel = (visibleToPlayers: boolean) => (): ResourceDefinition[] => [{ ...HP, slot: 2, visibleToPlayers }];
    ui.resourceDefsProvider = wheel(false);
    const without = playersFrame(beside).length;
    playersFrame(beside);
    ui.resourceDefsProvider = wheel(true);
    expect(playersFrame(beside).length).toBeGreaterThan(without);
    ui.resourceDefsProvider = wheel(false);
    expect(playersFrame(beside).length).toBe(without);
  });
});

describe('how far a players\' HUD is taken to reach', () => {
  it.each([20, 70, 200].flatMap((cell) => [0.75, 1, 2, 4].flatMap((size) => [0.1, 1, 4].flatMap((zoom) => [0.5, 1, 2].flatMap((ringScale) => [0, -99_999].map((elevation) => ({ cell, size, zoom, ringScale, elevation })))))))('takes in all of it: $cell px cells, size $size, zoom $zoom, ring $ringScale, height $elevation', ({ cell, size, zoom, ringScale, elevation }) => {
    const tokenSize = computeTokenPixelSize(cell, size);
    const keys = Array.from({ length: 6 }, (_, slot) => `r${slot}`);
    const token = { ...(store.getState().objects.tokens.t0 as Character), name: 'A goblin with a name longer than any token', size, elevation, conditions: ['a', 'b', 'c', 'd'], resources: Object.fromEntries(keys.map((key) => [key, { current: 999, max: 999 }])) };
    ui.resourceDefsProvider = () => keys.map((key, slot) => ({ ...HP, key, slot, visibleToPlayers: true }));
    ui.conditionDefsProvider = () => token.conditions.map((id) => ({ id, name: id, color: '#aa3333' }));
    ui.measurementProvider = () => ({ ...resolveMeasurementSettings(undefined, store.getState().grid), rangeBands: [{ name: 'Extreme distance, far beyond the range of any weapon or spell', maxSquares: 1 }] });
    Object.assign(groups.get('t0')!, { tokenSize });
    store.setState((state) => ({ grid: { ...state.grid!, size: cell }, tokenSettings: { ...state.tokenSettings, tokenRingSize: ringScale }, objects: { ...state.objects, tokens: { ...state.objects.tokens, t0: token } } }));
    ui.playerUIFor(zoom);
    const layer = ui.getPlayerViewLayers({ showTokenNameplates: true }).find(({ visible, layer: shown }) => visible && shown !== ui.getUIContainer())!.layer;
    const { minX, minY, maxX, maxY } = layer.children[0]!.getLocalBounds();
    const reach = Math.max(-minX, -minY, maxX, maxY);
    expect(reach).toBeGreaterThan(tokenSize / 2);
    expect(reach).toBeLessThan(playersHudReach({ tokenSize, cell, ringScale, zoom, raised: elevation !== 0 }));
  });
});

/** A token's bar numbers as they show now: their middle and where their white part ends against the bar's groove, in the bar's units. */
function numbersOf(tokenId: string): { renderable: boolean; alpha: number; texts: string[]; offMiddle: number; whiteEnd: number; groove: { minX: number; width: number } } {
  const all: Container[] = [ui.getTokenUI(tokenId)!.getContainer()];
  for (let i = 0; i < all.length; i++) all.push(...all[i]!.children);
  const numbers = all.find((part): part is BarNumbers => part instanceof BarNumbers)!;
  // The bar's parts in the order it adds them: rim, groove, fill, divisions, numbers
  const groove = numbers.parent!.children[1]!.getLocalBounds();
  const filled = numbers.children.find((part) => part instanceof Graphics)?.getLocalBounds();
  return {
    renderable: numbers.renderable, alpha: numbers.alpha,
    texts: all.filter((part): part is Text => part instanceof Text && within(part, numbers) && part.visible).map(({ text }) => text),
    offMiddle: numbers.position.y - (groove.minY + groove.maxY) / 2, whiteEnd: filled?.maxX ?? Number.NaN, groove: { minX: groove.minX, width: groove.width },
  };
}

describe('a number that fades in', () => {
  it('is placed in its first visible frame, after its value changed and the map was zoomed and panned while it was faded out', () => {
    vi.mocked(window.matchMedia).mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() } as unknown as MediaQueryList);
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'setTimeout', 'clearTimeout'] });
    try {
      const token = store.getState().objects.tokens.t2 as Character;
      ui.updateTokenUI('t2', { ...token, resources: { hp: { current: 9, max: 10 } } });
      // Its gauge and numbers move to the new value and come to rest
      for (let frame = 1; frame <= 120; frame++) ticker.update(frame * 16);
      const viewport = ui.getUIContainer().parent!;
      viewport.scale.set(3);
      viewport.position.set(-500, -300);
      viewport.emit('zoomed', {});
      vi.advanceTimersToNextFrame();
      store.setState({ selectedIds: ['t2'] });
      vi.advanceTimersToNextFrame();
      const shown = numbersOf('t2');
      expect(shown).toMatchObject({ renderable: true, texts: expect.arrayContaining(['9', '10']) });
      expect(shown.alpha).toBeGreaterThan(0);
      expect(shown.alpha).toBeLessThan(1);
      expect(shown.offMiddle).toBeCloseTo(0, 5);
      // Within the groove's edge, which its bounds take in: before, the fill ended at a fifth of it
      expect(shown.whiteEnd).toBeCloseTo(shown.groove.minX + shown.groove.width * 0.9, 0);
    } finally { vi.useRealTimers(); }
  });
});
