// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Container, Graphics } from 'pixi.js';
import type { Viewport } from 'pixi-viewport';
import { FINGER_STEPPER_SIZE, PANEL } from '../../../src/app/pixi/token-renderer/hud/panelSize';
import type { TokenGroupContainer } from '../../../src/app/pixi/token-renderer/types';
import { UIManager } from '../../../src/app/pixi/token-renderer/UIManager';
import { TokenUIRenderer } from '../../../src/app/pixi/TokenUIRenderer';
import { createViewAtlasStore } from '../../../src/app/storeFactory';
import type { Character } from '../../../src/app/types';
import { createInMemoryApp } from '../../mocks/inMemoryVault';
import { stubJsdomGraphics } from '../../mocks/jsdomGraphics';
import { HP, STRESS } from '../../mocks/resourceFixtures';

let pointer: 'fine' | 'coarse' = 'fine';
vi.mock('../../../src/app/platform/deviceProfile', async (original) => {
  const real = await original<typeof import('../../../src/app/platform/deviceProfile')>();
  return { ...real, deviceProfile: () => ({ ...real.deviceProfile(), get pointer() { return pointer; } }) };
});

const hero: Character = { id: 'hero', kind: 'character', name: 'Mira', showNameplate: true, imagePath: 'hero.png', x: 0, y: 0, size: 1, rotation: 0,
  resources: { hp: { current: 27, max: 38 }, stress: { current: 3, max: 6 } } };
/** How far apart two bars stand on the panel of the selected token. */
function rowStep(ui: TokenUIRenderer): number {
  ui.setSelectionState(true);
  const [first, second] = ui.getResourceSlots();
  return second!.top - first!.top;
}

let restoreGraphics: () => void;
beforeEach(() => { restoreGraphics = stubJsdomGraphics(); });
afterEach(() => { restoreGraphics(); pointer = 'fine'; });

describe('whose the panel is', () => {
  it('is said by the view that draws it: a finger\'s has rows as tall as one needs, whatever device it is on', () => {
    const { app } = createInMemoryApp({ files: {} });
    const ui = new TokenUIRenderer(createViewAtlasStore(app, 'whose'));
    ui.resourceDefsProvider = () => [HP, STRESS];
    ui.update(hero, 62);
    pointer = 'coarse';
    expect(rowStep(ui)).toBeCloseTo(PANEL.row + PANEL.rowGap);
    ui.finger = () => true;
    expect(rowStep(ui)).toBeCloseTo(FINGER_STEPPER_SIZE + PANEL.rowGap);
    ui.destroy();
  });

  it('is said by the device for the game master', () => {
    const { app } = createInMemoryApp({ files: {} });
    const store = createViewAtlasStore(app, 'whose-gm');
    const viewport = Object.assign(new Container(), { options: { events: { domElement: document.body.createEl('canvas') } } });
    const group = Object.assign(new Container(), { tokenId: 'hero', tokenSize: 62 });
    group.addChild(Object.assign(new Graphics(), { label: 'tokenSprite' }));
    const manager = new UIManager(viewport as unknown as Viewport, store, 'whose-gm');
    try {
      manager.resourceDefsProvider = () => [HP, STRESS];
      const ui = manager.createTokenUI('hero', group as unknown as TokenGroupContainer, hero)!;
      expect(rowStep(ui)).toBeCloseTo(PANEL.row + PANEL.rowGap);
      pointer = 'coarse';
      expect(rowStep(ui)).toBeCloseTo(FINGER_STEPPER_SIZE + PANEL.rowGap);
    } finally { manager.destroyAll(); }
  });
});
