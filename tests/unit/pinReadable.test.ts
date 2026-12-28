// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Texture, type Container, type EventSystem } from 'pixi.js';
import { Viewport } from 'pixi-viewport';
import { EventEmitter } from '../../src/app/utils/typedEmitter';
import { PinRenderer } from '../../src/app/pixi/PinRenderer';
import { viewAudience } from '../helpers/viewAudience';
import { lockedPinEntry, readablePinEntry } from '../../src/app/pixi/pinReadableMenu';
import { createViewAtlasStore } from '../../src/app/storeFactory';
import { getHistoryStore } from '../../src/app/stores/history';
import type { NotePin } from '../../src/app/types';
import { createInMemoryApp } from '../mocks/inMemoryVault';

// jsdom has no 2D canvas, so pin glyphs cannot be rasterised here.
vi.mock('../../src/app/pixi/utils/pinIconTexture', () => ({
  createPinIconTexture: vi.fn(() => new Texture()),
}));

let cleanup: (() => void) | null = null;

function setup(): { renderer: PinRenderer; store: ReturnType<typeof createViewAtlasStore> } {
  const events = { domElement: document.createElement('canvas') } as unknown as EventSystem;
  const viewport = new Viewport({ screenWidth: 800, screenHeight: 600, events });
  const { app } = createInMemoryApp({ files: { 'Keep.md': '# Keep' } });
  const store = createViewAtlasStore(app, 'pin-readable-view');
  store.getState().setPersistenceEnabled(false);
  store.getState().setMapPath('maps/pins.atlasmap');
  const renderer = new PinRenderer(viewport, new EventEmitter(), store, viewAudience(store).audience);
  cleanup = () => {
    renderer.destroy();
    viewport.destroy();
  };
  return { renderer, store };
}

/** The readable marks a pin's face carries, wherever in it they stand. */
const marks = (renderer: PinRenderer): number => {
  const count = (node: Container): number => node.children.reduce((sum, child) => sum + (child.label === 'pin-readable-mark' ? 1 : 0) + count(child as Container), 0);
  return count(renderer.getPinContainer());
};

describe('a pin players may read', () => {
  afterEach(() => {
    cleanup?.();
    cleanup = null;
  });

  it('is switched in the pin menu, one undo step, and marked on the GM\'s canvas while it is on', () => {
    const { renderer, store } = setup();
    const id = store.getState().addNotePin(10, 20, 'Keep.md#Cellar');
    const pin = (): ReturnType<typeof store.getState>['objects']['pins'][string] | undefined => store.getState().objects.pins[id];
    expect(marks(renderer)).toBe(0);
    const entry = readablePinEntry(store, pin()!);
    expect(entry).toMatchObject({ type: 'item', label: 'Reveal to players', checked: false });
    if (entry?.type === 'item') void entry.onClick();
    expect(pin()?.readable).toBe(true);
    expect(marks(renderer)).toBe(1);
    const off = readablePinEntry(store, pin()!);
    expect(off).toMatchObject({ checked: true });
    if (off?.type === 'item') void off.onClick();
    expect(pin()).not.toHaveProperty('readable');
    expect(marks(renderer)).toBe(0);
    getHistoryStore(store)?.getState().undo();
    expect(pin()?.readable).toBe(true);
  });

  it('for a pin that links a scene, is on until the GM hides the pin from players, one undo step', () => {
    const { store } = setup();
    const id = store.getState().addNotePin(10, 20, 'Scenes/Crypt.atlasmap#Hall');
    const pin = (): ReturnType<typeof store.getState>['objects']['pins'][string] | undefined => store.getState().objects.pins[id];
    const entry = readablePinEntry(store, pin()!);
    expect(entry).toMatchObject({ type: 'item', label: 'Reveal to players', checked: true });
    if (entry?.type === 'item') void entry.onClick();
    expect(pin()?.gmOnly).toBe(true);
    expect(pin()).not.toHaveProperty('readable');
    const on = readablePinEntry(store, pin()!);
    expect(on).toMatchObject({ checked: false });
    if (on?.type === 'item') void on.onClick();
    expect(pin()).not.toHaveProperty('gmOnly');
    getHistoryStore(store)?.getState().undo();
    expect(pin()?.gmOnly).toBe(true);
  });

  it('is not offered for a pin that links a folder of encounters', () => {
    const { store } = setup();
    const id = store.getState().addNotePin(10, 20, 'atlas-vtt/collections/dungeon/encounters/Goblins');
    expect(readablePinEntry(store, store.getState().objects.pins[id]!)).toBeNull();
  });

  it('that opens a scene has three states: open, locked and hidden; one of a note, or hidden, offers no lock', () => {
    const { store } = setup();
    const id = store.getState().addNotePin(10, 20, 'scenes/Town.atlasmap');
    const pin = (): NotePin => store.getState().objects.pins[id]!;
    const press = (entry: ReturnType<typeof lockedPinEntry>): void => { if (entry?.type === 'item') void entry.onClick(); };
    expect(lockedPinEntry(store, pin())).toMatchObject({ label: 'Locked for players', checked: false });
    press(lockedPinEntry(store, pin()));
    expect(pin().locked).toBe(true);
    expect(readablePinEntry(store, pin())).toMatchObject({ checked: true });
    press(readablePinEntry(store, pin()));
    expect(lockedPinEntry(store, pin())).toBeNull();
    press(readablePinEntry(store, pin()));
    press(lockedPinEntry(store, pin()));
    expect(pin()).not.toHaveProperty('locked');
    const note = store.getState().addNotePin(30, 20, 'Keep.md');
    expect(lockedPinEntry(store, store.getState().objects.pins[note]!)).toBeNull();
  });
});
