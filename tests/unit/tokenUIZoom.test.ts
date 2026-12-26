// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Text, type Container } from 'pixi.js';
import { createStore } from 'zustand/vanilla';
import type { MeasurementSettings } from '../../src/app/grid/measurementFormat';
import { TokenUIRenderer } from '../../src/app/pixi/TokenUIRenderer';
import { computeTokenPixelSize, NAMEPLATE_TEXT, restingTokenUIScale, selectedTokenUIScale } from '../../src/app/pixi/token-renderer/tokenSizing';
import type { Character } from '../../src/app/types';
import { stubJsdomGraphics } from '../mocks/jsdomGraphics';

const FEET: MeasurementSettings = { mode: 'metric', unitType: 'feet', unitDistance: 5, ruleDistance: 5, diagonalRule: 'alternating', rangeBands: [], coneAngle: 90 };
const SPRITE = computeTokenPixelSize(70, 1);

let restoreGraphics: (() => void) | undefined;
let made: TokenUIRenderer | undefined;
afterEach(() => {
  made?.destroy();
  made = undefined;
  restoreGraphics?.();
  restoreGraphics = undefined;
  vi.restoreAllMocks();
});

const goblin = (more: Partial<Character> = {}): Character => ({
  id: 'goblin', kind: 'character', name: 'Goblin', imagePath: '', x: 0, y: 0, ...more,
});

/** A token's UI on a 70 px grid at `zoom()`, with what it told the controls of its scale. */
function tokenUI(zoom: () => number): { ui: TokenUIRenderer; told: number[] } {
  restoreGraphics = stubJsdomGraphics();
  // Reduced motion: a selected token's UI takes its size at once
  vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() } as unknown as MediaQueryList);
  vi.spyOn(Text.prototype, 'getLocalBounds').mockReturnValue({ width: 60, height: 20 } as ReturnType<Text['getLocalBounds']>);
  const store = createStore(() => ({ tokenSettings: { showNameplates: true }, grid: { size: 70 } }));
  const ui = new TokenUIRenderer(store as unknown as ConstructorParameters<typeof TokenUIRenderer>[0]);
  made = ui;
  ui.measurementProvider = () => FEET;
  ui.zoomProvider = zoom;
  const told: number[] = [];
  ui.onScaleChange = (scale) => told.push(scale);
  return { ui, told };
}

describe('a token\'s UI on zoom', () => {
  it('lets a zoom step pass a resting token by, and takes the zoom up once the token is selected', () => {
    let zoom = 1;
    const { ui, told } = tokenUI(() => zoom);
    ui.update(goblin(), SPRITE);
    const resting = restingTokenUIScale(70);
    expect(ui.getUIScale()).toBeCloseTo(resting);
    told.length = 0;
    zoom = 0.25;
    ui.refreshScale();
    expect(told).toEqual([]);
    expect(ui.getUIScale()).toBeCloseTo(resting);
    ui.setSelectionState(true);
    expect(ui.getUIScale()).toBeCloseTo(selectedTokenUIScale(resting, 0.25));
    told.length = 0;
    zoom = 0.5;
    ui.refreshScale();
    expect(told.at(-1)).toBeCloseTo(selectedTokenUIScale(resting, 0.5));
  });

  it('stands a height chip that shows after a zoom at that zoom\'s size', () => {
    let zoom = 1;
    const { ui } = tokenUI(() => zoom);
    ui.update(goblin({ elevation: 30 }), SPRITE);
    const chip = ui.getContainer().getChildByLabel('heightChip') as Container;
    const onScreen = chip.scale.x * zoom;
    ui.setHeld(true);
    expect(chip.visible).toBe(false);
    zoom = 4;
    ui.refreshScale();
    ui.setHeld(false);
    expect(chip.visible).toBe(true);
    expect(chip.scale.x * zoom).toBeCloseTo(onScreen);
  });
});

describe('a resting name on the map', () => {
  const nameOf = (ui: TokenUIRenderer): Text => ui.getContainer().children[0]!.children.find((child): child is Text => child instanceof Text)!;
  /** How tall the name's letters are on screen, by its font's size. */
  const onScreen = (ui: TokenUIRenderer, zoom: number): number => NAMEPLATE_TEXT.fontSize * nameOf(ui).scale.x * ui.getUIScale() * zoom;

  it('keeps one size on the map at every zoom, and waits for the pointer once it is too small to read', () => {
    let zoom = 1;
    const { ui } = tokenUI(() => zoom);
    ui.update(goblin({ name: 'Brother Tam of the Lantern Bearers' }), SPRITE);
    const usual = onScreen(ui, 1);
    const written = nameOf(ui).text;
    const bars = ui.getResourceSlots();
    for (zoom of [3, 0.8, 0.7]) {
      ui.refreshScale();
      expect(onScreen(ui, zoom)).toBeCloseTo(usual * zoom);
      expect(nameOf(ui).text).toBe(written);
      expect(nameOf(ui).renderable).toBe(true);
    }
    zoom = 0.4;
    ui.refreshScale();
    expect(nameOf(ui).renderable).toBe(false);
    // The bars stay where they are without it
    expect(ui.getResourceSlots()).toEqual(bars);
  });

  it('comes up as the map is zoomed in on a token that was made on one zoomed out', () => {
    let zoom = 0.4;
    const { ui } = tokenUI(() => zoom);
    ui.update(goblin(), SPRITE);
    expect(nameOf(ui).renderable).toBe(false);
    zoom = 1;
    ui.refreshScale();
    expect(nameOf(ui).renderable).toBe(true);
    expect(nameOf(ui).alpha).toBeGreaterThan(0.5);
  });

  it('can be read on its panel on a map zoomed out, and is cut at the same letter there', () => {
    let zoom = 0.4;
    const { ui } = tokenUI(() => zoom);
    ui.update(goblin({ name: 'Brother Tam of the Lantern Bearers of the North' }), SPRITE);
    const written = nameOf(ui).text;
    ui.setSelectionState(true);
    ui.refreshScale();
    expect(nameOf(ui).renderable).toBe(true);
    expect(onScreen(ui, zoom)).toBeCloseTo(9);
    expect(nameOf(ui).text).toBe(written);
    zoom = 1;
    ui.refreshScale();
    expect(onScreen(ui, zoom)).toBeCloseTo(9);
  });
});

describe('where a token\'s UI reaches, told to whoever finds tokens by it', () => {
  /** The UI's bounds around the token each time it told that they may have changed. */
  function telling(ui: TokenUIRenderer): number[] {
    const widths: number[] = [];
    ui.onExtentChange = () => widths.push(ui.getContainer().getLocalBounds().width);
    return widths;
  }

  it('tells as a selected token\'s UI grows with a zoom out, as it stands once laid out, and nothing of a resting token\'s zoom', () => {
    let zoom = 1;
    const { ui } = tokenUI(() => zoom);
    ui.update(goblin(), SPRITE);
    const told = telling(ui);
    zoom = 0.25;
    ui.refreshScale();
    expect(told).toEqual([]);
    ui.setSelectionState(true);
    const selected = ui.getContainer().getLocalBounds().width;
    expect(told.at(-1)).toBeCloseTo(selected);
    told.length = 0;
    zoom = 0.1;
    ui.refreshScale();
    const zoomedOut = ui.getContainer().getLocalBounds().width;
    expect(zoomedOut).toBeGreaterThan(selected * 2);
    expect(told.at(-1)).toBeCloseTo(zoomedOut);
    ui.setSelectionState(false);
    expect(told.at(-1)).toBeCloseTo(ui.getContainer().getLocalBounds().width);
    expect(told.at(-1)).toBeLessThan(zoomedOut / 2);
  });

  it('tells when its height chip, which keeps its size on screen, shows again', () => {
    const zoom = 0.1;
    const { ui } = tokenUI(() => zoom);
    ui.update(goblin({ elevation: 30 }), SPRITE);
    const told = telling(ui);
    ui.setHeld(true);
    const held = told.at(-1);
    ui.setHeld(false);
    expect(told.at(-1)).toBeGreaterThan(held!);
    expect(told.at(-1)).toBeCloseTo(ui.getContainer().getLocalBounds().width);
  });
});
