// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Text } from 'pixi.js';
import { createStore } from 'zustand/vanilla';
import { TokenUIRenderer, type PlayerNameplateSettings } from '../../src/app/pixi/TokenUIRenderer';
import { nameplateBadge, nameplateTextMultiplier } from '../../src/app/pixi/token-renderer/nameplateSize';
import { clampNameplateSize, NAMEPLATE_SIZE, viewNameplateSize } from '../../src/app/services/nameplateSize';
import { computeTokenPixelSize, NAMEPLATE_HEIGHT, NAMEPLATE_TEXT, restingTokenUIScale, SELECTED_TOKEN_UI_SCREEN_SCALE } from '../../src/app/pixi/token-renderer/tokenSizing';
import type { Character } from '../../src/app/types';
import { stubJsdomGraphics } from '../mocks/jsdomGraphics';

const CLAMP_CASES = [
  { description: 'a missing size is the normal size', value: undefined, expected: 8 },
  { description: 'a size that is not a number is the normal size', value: Number.NaN, expected: 8 },
  { description: 'a size below the range is the smallest', value: 3, expected: 6 },
  { description: 'the normal size stays', value: 8, expected: 8 },
  { description: 'a size between whole units is rounded', value: 14.4, expected: 14 },
  { description: 'a size above the range is the largest', value: 40, expected: 36 },
] as const;

const VIEW_CASES = [
  { description: 'a token without a size follows its view\'s default', token: undefined, scene: 8, view: 20, expected: 20 },
  { description: 'the GM view shows a token\'s size as it was typed', token: 14, scene: 10, view: 10, expected: 14 },
  { description: 'a larger player default keeps a token as much larger than the others', token: 14, scene: 8, view: 20, expected: 35 },
  { description: 'a size beyond the range is kept at the largest', token: 30, scene: 8, view: 20, expected: 36 },
  { description: 'a smaller player default keeps a token as much smaller', token: 6, scene: 12, view: 8, expected: 6 },
  { description: 'a missing scene default is the normal size', token: 16, scene: undefined, view: 8, expected: 16 },
] as const;

const MULTIPLIER_CASES = [
  { description: 'the normal size is the usual nameplate', size: 8, expected: 1 },
  { description: 'a larger size is that much larger', size: 16, expected: 2 },
  { description: 'a smaller size is that much smaller', size: 6, expected: 0.75 },
  { description: 'a size beyond the range counts as the largest', size: 99, expected: 36 / 8 },
  { description: 'a missing size is the normal size', size: undefined, expected: 1 },
] as const;

const BADGE_CASES = [
  { description: 'keeps a normal nameplate at its usual height and padding', multiplier: 1, expectedWidth: 40, expectedHeight: NAMEPLATE_HEIGHT },
  { description: 'grows a larger nameplate by the text and not by the padding', multiplier: 2, expectedWidth: 80 * NAMEPLATE_TEXT.textScale * 2 + NAMEPLATE_TEXT.padding * 2, expectedHeight: 24 * NAMEPLATE_TEXT.textScale * 2 + (NAMEPLATE_HEIGHT - 24 * NAMEPLATE_TEXT.textScale) },
] as const;

describe('nameplate size', () => {
  it('has the normal size as the one a nameplate always had', () => {
    expect(NAMEPLATE_SIZE).toEqual({ min: 6, max: 36, normal: 8 });
  });

  it.each(CLAMP_CASES)('$description', ({ value, expected }) => {
    expect(clampNameplateSize(value)).toBe(expected);
  });

  it.each(VIEW_CASES)('$description', ({ token, scene, view, expected }) => {
    expect(viewNameplateSize(token, scene, view)).toBe(expected);
  });

  it.each(MULTIPLIER_CASES)('$description', ({ size, expected }) => {
    expect(nameplateTextMultiplier(size)).toBeCloseTo(expected);
  });

  it.each(BADGE_CASES)('$description', ({ multiplier, expectedWidth, expectedHeight }) => {
    const badge = nameplateBadge(80, 24, multiplier);
    expect(badge.width).toBeCloseTo(expectedWidth);
    expect(badge.height).toBeCloseTo(expectedHeight);
  });
});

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

const hero = (more: Partial<Character> = {}): Character => ({
  id: 'hero', kind: 'character', name: 'Hero', imagePath: '', x: 0, y: 0, showNameplate: true, ...more,
});

/** A token's UI on a 70 px grid whose scene shows names at `sceneSize`, at `zoom()`. */
function tokenUI(sceneSize: number | undefined, zoom: () => number): { ui: TokenUIRenderer; store: ReturnType<typeof createStore<{ tokenSettings: object; grid: { size: number } }>> } {
  restoreGraphics = stubJsdomGraphics();
  // Reduced motion: a selected token's UI takes its size at once
  vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() } as unknown as MediaQueryList);
  vi.spyOn(Text.prototype, 'getLocalBounds').mockReturnValue({ width: 80, height: 24 } as ReturnType<Text['getLocalBounds']>);
  const store = createStore(() => ({
    tokenSettings: { showNameplates: false, ...(sceneSize !== undefined && { nameplateSize: sceneSize }) },
    grid: { size: 70 },
  }));
  const ui = new TokenUIRenderer(store as unknown as ConstructorParameters<typeof TokenUIRenderer>[0]);
  made = ui;
  ui.zoomProvider = zoom;
  return { ui, store };
}

/** How large the drawn name is next to the normal nameplate, and the scale of the layer it is drawn in. */
function drawnName(ui: TokenUIRenderer): { relative: number; worldScale: number } {
  const nameText = (ui as unknown as { nameText: Text }).nameText;
  return { relative: nameText.scale.x / NAMEPLATE_TEXT.textScale, worldScale: nameText.scale.x * (nameText.parent?.scale.x ?? 0) };
}

const PLAYERS: PlayerNameplateSettings = { showTokenNameplates: true, nameplateSize: 20 };

const DRAWN_CASES = [
  { description: 'a token without a size is drawn at the normal size', scene: undefined, token: undefined, players: undefined, expected: 1 },
  { description: 'a token without a size follows the scene\'s default', scene: 16, token: undefined, players: undefined, expected: 2 },
  { description: 'a token\'s own size is the size typed', scene: 8, token: 12, players: undefined, expected: 1.5 },
  { description: 'the players\' copy follows the player view\'s default', scene: 8, token: undefined, players: PLAYERS, expected: 2.5 },
  { description: 'the players\' copy keeps a token\'s size relative to the scene\'s', scene: 8, token: 12, players: PLAYERS, expected: 3.75 },
] as const;

describe('a nameplate drawn at its size', () => {
  it.each(DRAWN_CASES)('$description', ({ scene, token, players, expected }) => {
    const { ui } = tokenUI(scene, () => 1);
    ui.update(hero(token === undefined ? {} : { nameplateSize: token }), SPRITE, players);
    expect(drawnName(ui).relative).toBeCloseTo(expected);
  });

  it('draws the new size when the scene\'s default changes', () => {
    const { ui, store } = tokenUI(8, () => 1);
    ui.update(hero(), SPRITE);
    expect(drawnName(ui).relative).toBeCloseTo(1);
    store.setState({ tokenSettings: { showNameplates: false, nameplateSize: 24 } });
    ui.update(hero(), SPRITE);
    expect(drawnName(ui).relative).toBeCloseTo(3);
  });

  const SELECTED_CASES = [
    { description: 'the normal size, zoomed far out', size: 8, zoom: 0.25 },
    { description: 'the normal size, zoomed out', size: 8, zoom: 0.5 },
    { description: 'a larger size, zoomed far out', size: 20, zoom: 0.25 },
    { description: 'a larger size, zoomed out', size: 20, zoom: 0.5 },
  ] as const;

  it.each(SELECTED_CASES)('keeps $description, on a selected token the size on screen the bars have: the UI\'s scale carries it', ({ size, zoom }) => {
    const { ui } = tokenUI(8, () => zoom);
    ui.update(hero({ nameplateSize: size }), SPRITE);
    const atRest = drawnName(ui).worldScale;
    expect(atRest).toBeCloseTo(restingTokenUIScale(70) * NAMEPLATE_TEXT.textScale * size / NAMEPLATE_SIZE.normal);
    ui.setSelectionState(true);
    expect(ui.getUIScale()).toBeCloseTo(SELECTED_TOKEN_UI_SCREEN_SCALE / zoom);
    expect(drawnName(ui).worldScale * zoom).toBeCloseTo(SELECTED_TOKEN_UI_SCREEN_SCALE * NAMEPLATE_TEXT.textScale * size / NAMEPLATE_SIZE.normal);
  });
});
