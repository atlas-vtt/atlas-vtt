// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { Container } from 'pixi.js';
import { createStore } from 'zustand/vanilla';
import { UIManager } from '../../src/app/pixi/token-renderer/UIManager';
import { captureWithLayerVisibility } from '../helpers/layerCapture';

// Text rasterization requires a GPU/canvas; keep the real display tree and UI manager.
vi.mock('../../src/app/pixi/TokenUIRenderer', async () => {
  const { Container } = await import('pixi.js');
  return { TokenUIRenderer: class {
    container = new Container();
    update = vi.fn();
    setPlayersView = vi.fn();
    setPilePlace = vi.fn();
    setHoverState = vi.fn();
    setHiddenWithToken = vi.fn();
    setUnder = vi.fn();
    stackBox = (): null => null;
    artRadius = (): number => 31;
    destroy = vi.fn();
    getContainer() { return this.container; }
  } };
});

it('renders separate player token overlays using the player settings and restores the DM layers', () => {
  const viewport = new Container();
  const token = { id: 'hero', kind: 'character', name: 'Hero', resources: { hp: { current: 10, max: 10 } } };
  const store = createStore(() => ({ grid: { size: 70 }, objects: { tokens: { hero: token } } }));
  const manager = new UIManager(viewport as any, store as any, 'test', true);
  const sprite = new Container(); sprite.position.set(100, 200);
  manager.setTokenSpriteProvider(() => sprite);
  manager.createTokenUI('hero', sprite, token as any);
  const settings = { showTokenNameplates: true };
  const layers = manager.getPlayerViewLayers(settings);
  const playerLayer = layers.find(entry => entry.visible)!.layer as Container;
  captureWithLayerVisibility(layers, () => {}, () => {
    expect(manager.getUIContainer().visible).toBe(false);
    expect(playerLayer.visible).toBe(true);
    expect(playerLayer.children[0]?.position).toMatchObject({ x: 100, y: 200 });
  });
  expect(manager.getUIContainer().visible).toBe(true);
  expect(playerLayer.visible).toBe(false);
  manager.getPlayerViewLayers({ showTokenNameplates: false });
  expect(playerLayer.children).toHaveLength(1);
  manager.destroyTokenUI('hero');
  expect(playerLayer.children).toHaveLength(0);
  manager.destroyAll();
});

it('does not forward the GM\'s map token hover to the player token UI', () => {
  const viewport = new Container();
  const token = { id: 'hero', kind: 'character', name: 'Hero', conditions: ['prone'] };
  const store = createStore(() => ({ grid: { size: 70 }, objects: { tokens: { hero: token } } }));
  const manager = new UIManager(viewport as any, store as any, 'test', true);
  const sprite = new Container();
  manager.setTokenSpriteProvider(() => sprite);
  manager.createTokenUI('hero', sprite, token as any);
  manager.setHoverState('hero', false);
  const layers = manager.getPlayerViewLayers({ showTokenNameplates: true });
  const player = (layers.find(entry => entry.visible)!.layer as Container).children[0]!;
  const gm = manager.getTokenUIs().hero as unknown as { setHoverState: ReturnType<typeof vi.fn> };
  const playerUI = (manager as unknown as { playerHuds: { of(id: string): { getContainer(): Container; setHoverState: ReturnType<typeof vi.fn> } } }).playerHuds.of('hero');
  expect(playerUI.getContainer()).toBe(player);
  expect(gm.setHoverState).toHaveBeenCalledWith(true, false);
  expect(playerUI.setHoverState).not.toHaveBeenCalled();
  manager.destroyAll();
});
