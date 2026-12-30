// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import type { FederatedPointerEvent } from 'pixi.js';
import type { Viewport } from 'pixi-viewport';
import type { App } from 'obsidian';
import type { GridSystem } from '../../src/app/grid/GridSystem';
import { InteractionController } from '../../src/app/pixi/token-renderer/InteractionController';
import { createViewAtlasStore } from '../../src/app/storeFactory';
import type { Token } from '../../src/app/types';
import type { EventEmitter } from '../../src/app/utils/typedEmitter';
import { createInMemoryApp } from '../mocks/inMemoryVault';

it('hands the statblock of a hovered token what its look is resolved from: its library token and its own changes', () => {
  const { app } = createInMemoryApp();
  const store = createViewAtlasStore(app, 'hover-preview');
  const hag = { id: 'a', kind: 'character', name: 'Bog Hag', imagePath: 'hag.webp', x: 3, y: 4, statblockPath: 'Hag.md', assetId: 'token-1', look: { over: { at: 0, width: 90 } } } as unknown as Token;
  store.setState({ persistenceEnabled: false, objects: { ...store.getState().objects, tokens: { a: hag } } });
  const emit = vi.fn();
  const viewport = { plugins: { pause: vi.fn(), resume: vi.fn() }, on: vi.fn(), off: vi.fn(), options: {} };
  const controller = new InteractionController(viewport as unknown as Viewport, store, {} as GridSystem, { emit } as unknown as EventEmitter, app as unknown as App);
  controller.handleViewportTokenHover('a', { clientX: 10, clientY: 20 } as FederatedPointerEvent);
  expect(emit).toHaveBeenCalledWith('pin-hover-preview', expect.objectContaining({
    pin: expect.objectContaining({ type: 'token', id: 'a', notePath: 'Hag.md', x: 3, y: 4, assetId: 'token-1', look: { over: { at: 0, width: 90 } } }),
  }));
});
