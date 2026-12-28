import '../setup/obsidianDom';
import { Application, Container, RenderTexture, Sprite, Texture, Ticker } from 'pixi.js';
import { Viewport } from 'pixi-viewport';
import { afterEach, expect, it, vi } from 'vitest';
import { GridSystem } from '../../src/app/grid/GridSystem';
import { createTestRenderer } from '../../src/app/pixi/lighting/engine/__tests__/gpuTestUtils';
import { TokenRenderer } from '../../src/app/pixi/TokenRenderer';
import { destroyTree } from '../../src/app/pixi/utils/destroyTree';
import { createViewAtlasStore } from '../../src/app/storeFactory';
import { EventEmitter } from '../../src/app/utils/typedEmitter';
import { picture } from '../helpers/lookFixtures';
import { mapImageViewOf } from '../helpers/fakeMapImageView';
import { viewAudience } from '../helpers/viewAudience';
import { createInMemoryApp } from '../mocks/inMemoryVault';

vi.mock('events', async () => import('eventemitter3'));

/** The token in the GM's hand (`TokenRenderer.previewToken`) holds its art as a placed token does, through a change of its file too. */

const SIDE = 256;
const ART = 'tokens/goblin.png';
const undo: (() => void)[] = [];

afterEach(() => {
  for (const step of undo.splice(0).reverse()) step();
});

type Rgb = readonly [number, number, number];
const isRed = ([r, g, b]: Rgb): boolean => r > g + 80 && r > b + 80;
const isBlue = ([r, g, b]: Rgb): boolean => b > r + 80 && b > g + 60;

async function png(colour: string): Promise<ArrayBuffer> {
  const response = await fetch(picture(64, 64, (context) => {
    context.fillStyle = colour;
    context.fillRect(0, 0, 64, 64);
  }));
  return response.arrayBuffer();
}

it('draws the art of the token in hand anew when its file changes, never the art that change destroyed', async () => {
  const renderer = await createTestRenderer(SIDE);
  const app = new Application();
  app.renderer = renderer;
  app.ticker = new Ticker();
  const viewport = new Viewport({ screenWidth: SIDE, screenHeight: SIDE, worldWidth: SIDE, worldHeight: SIDE, events: renderer.events });
  app.stage.addChild(viewport);
  const floor = new Sprite(Texture.WHITE);
  floor.setSize(SIDE, SIDE);
  const vault = createInMemoryApp();
  await vault.app.vault.createBinary(ART, await png('#ff2020'));
  const store = createViewAtlasStore(vault.app, 'preview-art-test');
  store.getState().setPersistenceEnabled(false);
  store.setState({ mapPath: 'maps/a.atlasmap', isMapLoading: false, isGMView: true });
  const events = new EventEmitter();
  const grid = new GridSystem(app, viewport, mapImageViewOf(floor), { size: 40, enabled: false, color: 0xffffff });
  const tokens = new TokenRenderer(vault.app, viewport, grid, () => {}, store, events, viewAudience(store, events).audience, 'preview-art-test');
  tokens.setPixiApp(app);
  const target = RenderTexture.create({ width: SIDE, height: SIDE });
  undo.push(() => {
    tokens.destroy();
    grid.destroy();
    target.destroy(true);
    app.ticker.destroy();
    destroyTree(viewport);
    app.stage.destroy();
    renderer.destroy();
  });

  const preview = await tokens.previewToken({ x: 0, y: 0, size: 1, imagePath: ART });
  undo.push(() => preview.release());
  const stage = new Container();
  stage.addChild(preview.group);
  preview.group.position.set(SIDE / 2);
  const centre = (): Rgb => {
    renderer.render({ container: stage, target, clear: true, clearColor: [0, 0, 0, 1] });
    const { pixels } = renderer.extract.pixels({ target });
    const o = ((SIDE / 2) * SIDE + SIDE / 2) * 4;
    return [pixels[o]!, pixels[o + 1]!, pixels[o + 2]!];
  };
  expect(isRed(centre())).toBe(true);

  const file = vault.app.vault.getFileByPath(ART)!;
  await vault.app.vault.modifyBinary(file, await png('#2040ff'));
  vault.emit('modify', file);
  await vi.waitFor(() => expect(isBlue(centre())).toBe(true), { timeout: 5000, interval: 20 });
});
