// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Container, Graphics } from 'pixi.js';
import type { Viewport } from 'pixi-viewport';
import { UIManager } from '../../../src/app/pixi/token-renderer/UIManager';
import type { TokenGroupContainer } from '../../../src/app/pixi/token-renderer/types';
import { createViewAtlasStore } from '../../../src/app/storeFactory';
import type { Character } from '../../../src/app/types';
import { createInMemoryApp } from '../../mocks/inMemoryVault';
import { stubJsdomGraphics } from '../../mocks/jsdomGraphics';
import { manualTicker } from '../../mocks/manualTicker';
import { HP, STRESS } from '../../mocks/resourceFixtures';

const hero: Character = { id: 'hero', kind: 'character', name: 'Mira', showNameplate: true, imagePath: 'hero.png', x: 0, y: 0, size: 1, rotation: 0,
  resources: { hp: { current: 27, max: 38 }, stress: { current: 3, max: 6 } } };
/** What only the game master sees: the panel with its parts, the numbers that rise, the handles. */
const GM_ONLY = ['hudPanel', 'hudGround', 'hudName', 'hintChip', 'valueDelta', 'tokenHandle', 'tokenHandles', 'wheelSteppers'];

let restoreGraphics: () => void;
beforeEach(() => {
  restoreGraphics = stubJsdomGraphics();
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'setTimeout', 'clearTimeout'] });
});
afterEach(() => { restoreGraphics(); vi.useRealTimers(); });

/** The labels of the GM's parts drawn under `roots`. */
function gmPartsIn(roots: readonly Container[]): string[] {
  return roots.flatMap((root) => (root.visible && root.renderable && root.alpha > 0 ? [...(GM_ONLY.includes(root.label) ? [root.label] : []), ...gmPartsIn(root.children)] : []));
}

describe('the players\' picture while the GM works a token\'s HUD', () => {
  it('has none of it: no panel, no buttons, no handles and no number of what was lost', () => {
    const { app } = createInMemoryApp({ files: {} });
    const store = createViewAtlasStore(app, 'players-hud');
    store.setState({ persistenceEnabled: false, objects: { ...store.getState().objects, tokens: { hero } } });
    const { ticker, advance } = manualTicker();
    const viewport = Object.assign(new Container(), { options: { ticker, events: { domElement: document.body.createEl('canvas') } } });
    const group = Object.assign(new Container(), { tokenId: 'hero', tokenSize: 62 });
    group.addChild(Object.assign(new Graphics(), { label: 'tokenSprite' }));
    viewport.addChild(group);
    const manager = new UIManager(viewport as unknown as Viewport, store, 'players-hud');
    try {
      manager.resourceDefsProvider = () => [HP, { ...STRESS, visibleToPlayers: true }];
      manager.setTokenSpriteProvider(() => group as unknown as TokenGroupContainer);
      const ui = manager.createTokenUI('hero', group as unknown as TokenGroupContainer, hero)!;
      store.getState().setSelection(['hero']);
      vi.advanceTimersByTime(1000);
      const players = { showTokenNameplates: true };
      manager.getPlayerViewLayers(players);
      const hurt: Character = { ...hero, resources: { ...hero.resources, hp: { current: 9, max: 38 } } };
      store.setState({ objects: { ...store.getState().objects, tokens: { hero: hurt } } });
      manager.updateTokenUI('hero', hurt);
      advance(50);
      expect(gmPartsIn([ui.getContainer(), manager.getControlsUI()!.getContainer()])).toEqual(expect.arrayContaining(['hudPanel', 'valueDelta', 'hudGround']));

      const layers = manager.getPlayerViewLayers(players);
      const shown = layers.filter(({ visible }) => visible).map(({ layer }) => layer);
      for (const layer of shown) layer.visible = true;
      expect(shown).toHaveLength(1);
      expect(gmPartsIn(shown)).toEqual([]);
      // The GM's own layers are named, so that the players' frame leaves them out
      const left = layers.filter(({ visible }) => !visible).map(({ layer }) => layer);
      expect(left).toEqual(expect.arrayContaining([manager.getUIContainer(), manager.getControlsUI()!.getContainer()]));
      expect(left.some(({ label }) => label === 'tokenHandles')).toBe(true);
    } finally { manager.destroyAll(); }
  });
});
