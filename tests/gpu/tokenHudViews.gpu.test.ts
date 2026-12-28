import '../setup/obsidianDom';
import { Application, Container, Graphics } from 'pixi.js';
import type { Viewport } from 'pixi-viewport';
import { afterEach, describe, expect, it } from 'vitest';
import type { TokenGroupContainer } from '../../src/app/pixi/token-renderer/types';
import { UIManager } from '../../src/app/pixi/token-renderer/UIManager';
import { createViewAtlasStore } from '../../src/app/storeFactory';
import type { Character } from '../../src/app/types';
import { captureWithLayerVisibility } from '../helpers/layerCapture';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { HP, STRESS } from '../mocks/resourceFixtures';

const [WIDTH, HEIGHT, ZOOM] = [760, 520, 2];
const v = (current: number, max: number): { current: number; max: number } => ({ current, max });
const token = (id: string, column: number, row: number, name: string, hp: number, stress: number, conditions: string[] = []): Character => ({
  id, kind: 'character', name, showNameplate: true, imagePath: 'a.png', x: 55 + 70 * column, y: 45 + 70 * row, size: 1, rotation: 0, resources: { hp: v(hp, 24), stress: v(stress, 6) }, conditions, conditionValues: { b: 2 },
});
/** A melee: tokens right below one another and side by side, long names, as many conditions as a token shows and more. */
const TOKENS = [
  token('a', 0, 0, 'Sable Sentinel', 23, 2, ['a']), token('b', 1, 0, 'Iris', 12, 1), token('c', 2, 0, 'Birdfolk Cutpurse', 5, 3, ['a', 'b']), token('d', 4, 0, 'Archmage of the Moor', 3, 6),
  token('e', 0, 1, 'Rowan', 14, 3, ['a', 'b', 'c']), token('f', 1, 1, 'Ember', 9, 4, ['a', 'b', 'c', 'd']), token('g', 2, 1, 'Jagged Knife Hexer', 0, 5, ['d']),
];
const CONDITIONS = ['#16a34a', '#7c3aed', '#d97706', '#eab308'].map((color, i) => ({ id: 'abcd'[i]!, name: `${'ABCD'[i]!} condition`, color, ...(i === 1 && { valued: true }) }));

const cleanup: (() => void)[] = [];
afterEach(() => {
  while (cleanup.length) cleanup.pop()!();
  document.body.className = '';
});

/** A view with `TOKENS`, and its picture as the GM has it and as the player window's frame does, on one ground. */
async function views(scheme: string): Promise<{ gm: () => Uint8ClampedArray; players: () => Uint8ClampedArray; settled: () => Promise<void> }> {
  document.body.className = scheme;
  const app = new Application();
  await app.init({ width: WIDTH, height: HEIGHT, preference: 'webgl', antialias: true, autoStart: false, backgroundColor: 0x5f7f56 });
  cleanup.push(() => app.destroy(true, { children: true }));
  const store = createViewAtlasStore(createInMemoryApp({ files: {} }).app, `views-${scheme}`);
  const state = store.getState();
  store.setState({ persistenceEnabled: false, grid: { ...state.grid, size: 70 }, objects: { ...state.objects, tokens: Object.fromEntries(TOKENS.map((one) => [one.id, one])) } });
  const viewport = Object.assign(new Container({ scale: ZOOM }), { top: 0, bottom: HEIGHT / ZOOM, options: { ticker: app.ticker } });
  app.stage.addChild(viewport);
  const manager = new UIManager(viewport as unknown as Viewport, store, 'views');
  cleanup.push(() => manager.destroyAll());
  manager.resourceDefsProvider = () => [{ ...HP, visibleToPlayers: true, slot: 0 }, { ...STRESS, visibleToPlayers: true, slot: 1 }];
  manager.conditionDefsProvider = () => CONDITIONS;
  const groups = new Map(TOKENS.map(({ id, x, y }) => [id, Object.assign(new Container({ position: { x, y } }), { tokenId: id, tokenSize: 62 }) as unknown as TokenGroupContainer]));
  manager.setTokenSpriteProvider((id) => groups.get(id) ?? null);
  for (const one of TOKENS) manager.createTokenUI(one.id, groups.get(one.id)!, one);
  manager.playerUIFor(ZOOM);
  const read = (): Uint8ClampedArray => {
    app.render();
    return app.renderer.extract.pixels({ target: app.stage, frame: app.screen }).pixels;
  };
  const players = (): Uint8ClampedArray => {
    let pixels = new Uint8ClampedArray();
    captureWithLayerVisibility(manager.getPlayerViewLayers({ showTokenNameplates: true }), () => undefined, () => { pixels = read(); });
    return pixels;
  };
  players();
  return { gm: read, players, settled: () => new Promise((resolve) => { window.setTimeout(resolve, 700); }) };
}

/** The pixels in which two pictures differ. */
const differing = (a: Uint8ClampedArray, b: Uint8ClampedArray): number => Array.from({ length: a.length / 4 }, (_, i) => i * 4).filter((i) => [0, 1, 2].some((channel) => a[i + channel] !== b[i + channel])).length;

describe('the tokens\' names, bars and conditions', () => {
  it.each(['theme-dark', 'theme-light'])('are the same in the player window as on the GM\'s map, to the pixel (%s)', async (scheme) => {
    const { gm, players, settled } = await views(scheme);
    const early = gm();
    await settled();
    const picture = gm();
    // The tokens with another right below have given way, so there is something to agree on
    expect(differing(early, picture)).toBeGreaterThan(500);
    expect(differing(picture, players())).toBe(0);
  });
});
