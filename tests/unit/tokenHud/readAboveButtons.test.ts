// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Container, Graphics, type FederatedPointerEvent } from 'pixi.js';
import type { Viewport } from 'pixi-viewport';
import type { TokenGroupContainer } from '../../../src/app/pixi/token-renderer/types';
import type { InteractionController } from '../../../src/app/pixi/token-renderer/InteractionController';
import { MapPointer } from '../../../src/app/pixi/pointer/MapPointer';
import { tokenPointer } from '../../../src/app/pixi/token-renderer/tokenPointer';
import { UIManager } from '../../../src/app/pixi/token-renderer/UIManager';
import { createViewAtlasStore } from '../../../src/app/storeFactory';
import type { Character } from '../../../src/app/types';
import { createInMemoryApp } from '../../mocks/inMemoryVault';
import { stubJsdomGraphics } from '../../mocks/jsdomGraphics';
import { HP } from '../../mocks/resourceFixtures';

const token = (id: string, y: number): Character => ({ id, kind: 'character', name: id, showNameplate: true, imagePath: 'a.png', x: 300, y, size: 1, rotation: 0, resources: { hp: { current: 9, max: 20 } } });
const FADE_MS = 100;

let restoreGraphics: () => void;
beforeEach(() => { restoreGraphics = stubJsdomGraphics(); vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'setTimeout', 'clearTimeout'] }); });
afterEach(() => { restoreGraphics(); vi.useRealTimers(); });

/** A map whose token `lower` is selected, with `upper` right above it, where the lower one's turn button lies. */
function table(): { manager: UIManager; pointer: MapPointer; viewport: Container; select: (id: string) => void; over: (id: string | null) => void; above: (id: string) => boolean; done: () => void } {
  const store = createViewAtlasStore(createInMemoryApp({ files: {} }).app, 'read-above');
  const tokens = { upper: token('upper', 300), lower: token('lower', 370) };
  store.setState({ persistenceEnabled: false, activeTool: 'select', objects: { ...store.getState().objects, tokens } });
  const viewport = Object.assign(new Container({ sortableChildren: true }), { toScreen: (point: { x: number; y: number }) => point, left: 0, top: 0, right: 900, bottom: 900, screenWidth: 900, screenHeight: 900, options: { events: { domElement: document.body.createEl('canvas') } } });
  const manager = new UIManager(viewport as unknown as Viewport, store, 'read-above');
  manager.resourceDefsProvider = () => [HP];
  const groups = new Map(Object.values(tokens).map((one) => {
    const group = Object.assign(new Container(), { tokenId: one.id, tokenSize: 62 });
    group.addChild(Object.assign(new Graphics(), { label: 'tokenSprite' }));
    group.position.set(one.x, one.y);
    return [one.id, group as unknown as TokenGroupContainer];
  }));
  viewport.addChild(new Container({ label: 'tokenContainer' })).addChild(...groups.values());
  manager.setTokenSpriteProvider((id) => groups.get(id) ?? null);
  for (const one of Object.values(tokens)) manager.createTokenUI(one.id, groups.get(one.id)!, one);
  const interaction = { handleViewportTokenHover: () => undefined, isDraggingTokens: () => false } as unknown as InteractionController;
  const pointer = new MapPointer({ store, placing: () => false, gmView: () => true });
  pointer.attach('tokens', tokenPointer({ store, viewport: viewport as unknown as Viewport, hitTest: () => 'upper', interaction, ui: manager }));
  const select = (id: string): void => { store.getState().setSelection([id]); vi.advanceTimersByTime(1_000); };
  select('lower');
  /** The turn and resize buttons, and the - and +, are all drawn before a token's HUD. */
  const above = (id: string): boolean => {
    viewport.sortChildren();
    const layerOf = (part: Container): number => { let at = part; while (at.parent && at.parent !== viewport) at = at.parent; return viewport.getChildIndex(at); };
    const buttons = [...manager.getRotationUI()!.getHandles(), ...manager.getResizeUI()!.getHandles(), manager.getControlsUI()!.getContainer()];
    expect(buttons.length).toBeGreaterThan(3);
    return buttons.every((button) => layerOf(button) < layerOf(manager.getTokenUI(id)!.getContainer()));
  };
  return { manager, pointer, viewport, select, above, over: (id) => { manager.setHoverState(id); vi.advanceTimersByTime(1_000); }, done: () => manager.destroyAll() };
}

describe('a token read beside a selected one', () => {
  it('has its panel over the selected token\'s buttons, until it has faded out', () => {
    const { manager, over, above, done } = table();
    expect(above('upper')).toBe(false);
    over('upper');
    expect(above('upper')).toBe(true);
    manager.setHoverState(null);
    vi.advanceTimersByTime(FADE_MS);
    expect(above('upper')).toBe(true);
    vi.advanceTimersByTime(1_000);
    expect(above('upper')).toBe(false);
    done();
  });

  it('gets its own buttons over it once it is selected', () => {
    const { over, select, above, done } = table();
    over('upper');
    select('upper');
    expect(above('upper')).toBe(false);
    done();
  });

  it('is on no picture of the players', () => {
    const { manager, viewport, over, done } = table();
    over('upper');
    const read = viewport.getChildByLabel('readTokenHud')!;
    expect(read.children).toHaveLength(1);
    const shown = (layers: ReturnType<UIManager['getGmViewLayers']>): boolean | undefined => layers.find(({ layer }) => layer === read)?.visible;
    expect([shown(manager.getGmViewLayers()), shown(manager.getPlayerViewLayers({ showTokenNameplates: true }))]).toEqual([true, false]);
    done();
  });

  it('is read no more once the pointer is on one of those buttons, so its panel never covers the one about to be pressed', () => {
    const { manager, pointer, viewport, above, done } = table();
    const move = (target: Container): void => {
      pointer.move({ x: 300, y: 330, event: { target } as unknown as FederatedPointerEvent });
      vi.advanceTimersByTime(1_000);
    };
    move(viewport);
    expect(above('upper')).toBe(true);
    move(manager.getRotationUI()!.getHandles()[0]!);
    expect(above('upper')).toBe(false);
    done();
  });
});
