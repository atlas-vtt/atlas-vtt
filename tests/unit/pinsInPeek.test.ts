// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Texture, type EventSystem } from 'pixi.js';
import { Viewport } from 'pixi-viewport';
import { EventEmitter } from '../../src/app/utils/typedEmitter';
import { PinRenderer } from '../../src/app/pixi/PinRenderer';
import { createViewAtlasStore } from '../../src/app/storeFactory';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { viewAudience, type ViewAudience } from '../helpers/viewAudience';

// jsdom has no 2D canvas, so pin glyphs cannot be rasterised here.
vi.mock('../../src/app/pixi/utils/pinIconTexture', () => ({
  createPinIconTexture: vi.fn(() => new Texture()),
}));

interface Harness {
  renderer: PinRenderer;
  view: ViewAudience;
  /** Whether the GM's pins show on the canvas. */
  gmPins(): boolean;
  /** The pins the players' layer shows on the canvas, none while it is hidden. */
  playersPins(): number;
  destroy(): void;
}

let current: Harness | null = null;
afterEach(() => {
  current?.destroy();
  current = null;
});

/** A GM's view with a pin shown to players and one that is the GM's alone, players seeing the whole map. */
function setup(): Harness {
  const events = { domElement: document.createElement('canvas') } as unknown as EventSystem;
  const viewport = new Viewport({ screenWidth: 800, screenHeight: 600, events });
  const { app } = createInMemoryApp({ files: { 'shared.md': '# Shared', 'secret.md': '# Secret' } });
  const store = createViewAtlasStore(app, `pins-peek-${Math.random()}`);
  store.getState().setPersistenceEnabled(false);
  store.getState().setMapPath('maps/pins.atlasmap');
  const bus = new EventEmitter();
  const view = viewAudience(store, bus);
  const renderer = new PinRenderer(viewport, bus, store, view.audience);
  renderer.setPlayerSight((points) => points.map(() => true));
  const shared = store.getState().addNotePin(10, 20, 'shared.md');
  store.getState().patchObject('pins', shared, { readable: true });
  store.getState().addNotePin(300, 200, 'secret.md');
  const playersLayer = viewport.getChildByLabel('pins-players')!;
  current = {
    renderer,
    view,
    gmPins: () => renderer.getPinContainer().visible,
    playersPins: () => (playersLayer.visible ? playersLayer.children.length : 0),
    destroy: () => {
      renderer.destroy();
      view.audience.destroy();
      viewport.destroy();
    },
  };
  return current;
}

describe('pins while the GM holds the key to see what the players see', () => {
  it('shows only the pins shared with players, and every pin again on release', () => {
    const { renderer, view, gmPins, playersPins } = setup();
    expect(gmPins()).toBe(true);
    expect(playersPins()).toBe(0);

    view.peek(true);
    expect(gmPins()).toBe(false);
    expect(playersPins()).toBe(1);
    expect(renderer.hitTestPins(300, 200)).toBeNull();

    view.peek(false);
    expect(gmPins()).toBe(true);
    expect(playersPins()).toBe(0);
    expect(renderer.hitTestPins(300, 200)).not.toBeNull();
  });
});
