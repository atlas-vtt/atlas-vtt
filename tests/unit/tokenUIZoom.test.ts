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

  it('keeps a size that can be read as the map is zoomed out, and waits for the pointer on a token that is a speck', () => {
    let zoom = 1;
    const { ui } = tokenUI(() => zoom);
    ui.update(goblin(), SPRITE);
    ui.setNameRoom(500, 500);
    const usual = onScreen(ui, 1);
    for (zoom of [0.9, 0.6, 0.4]) {
      ui.refreshScale(true);
      expect(onScreen(ui, zoom)).toBeGreaterThanOrEqual(10 - 1e-6);
      expect(onScreen(ui, zoom)).toBeLessThanOrEqual(usual + 1e-6);
      expect(nameOf(ui).renderable).toBe(true);
    }
    zoom = 0.3;
    ui.refreshScale(true);
    expect(nameOf(ui).renderable).toBe(false);
    zoom = 1;
    ui.refreshScale(true);
    expect(onScreen(ui, 1)).toBeCloseTo(usual);
    expect(nameOf(ui).renderable).toBe(true);
  });

  it('is cut to the room its neighbours leave, and gone where that is no more than a letter or two', () => {
    const { ui } = tokenUI(() => 1);
    ui.update(goblin({ name: 'Brother Tam of the Lantern' }), SPRITE);
    ui.setNameRoom(66, 66);
    expect(nameOf(ui).text).toMatch(/^Br.*…$/);
    const cut = nameOf(ui).text;
    ui.setNameRoom(20, 20);
    expect(nameOf(ui).renderable).toBe(false);
    ui.setNameRoom(66, 66);
    expect(nameOf(ui).text).toBe(cut);
    expect(nameOf(ui).renderable).toBe(true);
  });
});

describe('a resting name between neighbours as the map zooms', () => {
  it('is never cut anew: it shows as it was written, or not at all where it no longer fits', () => {
    let zoom = 1;
    const { ui } = tokenUI(() => zoom);
    const name = ui.getContainer().children[0]!.children.find((child): child is Text => child instanceof Text)!;
    ui.update(goblin({ name: 'Brother Tam of the Lantern' }), SPRITE);
    ui.setNameRoom(66, 66);
    const written = name.text;
    const shown: boolean[] = [];
    for (zoom of [0.9, 0.7, 0.5, 0.7, 0.9, 1, 2]) {
      ui.refreshScale();
      ui.refreshScale(true);
      ui.setNameRoom(66, 66);
      expect(name.text).toBe(written);
      shown.push(name.renderable);
    }
    expect(shown[2]).toBe(false);
    // The same zoom shows the same, whichever way it was come to
    expect(shown.slice(3, 5)).toEqual([shown[1], shown[0]]);
    expect(shown.at(-1)).toBe(true);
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
