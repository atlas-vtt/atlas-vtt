// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Container, Graphics, type Text } from 'pixi.js';
import type { Viewport } from 'pixi-viewport';
import { TokenUIRenderer } from '../../../src/app/pixi/TokenUIRenderer';
import { UIManager } from '../../../src/app/pixi/token-renderer/UIManager';
import type { TokenGroupContainer } from '../../../src/app/pixi/token-renderer/types';
import type { Box } from '../../../src/app/pixi/vision/polygonBounds';
import type { ResourceDefinition } from '../../../src/app/resources/resourceTypes';
import { createViewAtlasStore } from '../../../src/app/storeFactory';
import type { Character } from '../../../src/app/types';
import { createInMemoryApp } from '../../mocks/inMemoryVault';
import { stubJsdomGraphics } from '../../mocks/jsdomGraphics';
import { manualTicker } from '../../mocks/manualTicker';
import { HP, STRESS } from '../../mocks/resourceFixtures';

const hero: Character = { id: 'hero', kind: 'character', name: 'Mira', showNameplate: true, imagePath: 'hero.png', x: 0, y: 0, size: 1, rotation: 0,
  resources: { hp: { current: 27, max: 38 }, stress: { current: 3, max: 6 } } };
/** What only the game master sees: the panel with its parts, the handles. */
const GM_ONLY = ['hudPanel', 'hudGround', 'hudName', 'hintChip', 'tokenHandle', 'tokenHandles', 'wheelSteppers'];
const NUMBER = 'valueDelta';
const PLAYERS_SEE_HP: ResourceDefinition = { ...HP, visibleToPlayers: true };
const PLAYERS = { showTokenNameplates: true };

let restoreGraphics: () => void;
beforeEach(() => {
  restoreGraphics = stubJsdomGraphics();
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'setTimeout', 'clearTimeout'] });
});
afterEach(() => { restoreGraphics(); vi.useRealTimers(); });

/** The parts of the HUD labelled one of `labels` that are drawn under `roots`. */
function partsIn(roots: readonly Container[], labels: readonly string[]): Container[] {
  return roots.flatMap((root) => (root.visible && root.renderable && root.alpha > 0 ? [...(labels.includes(root.label) ? [root] : []), ...partsIn(root.children, labels)] : []));
}
const labelsIn = (roots: readonly Container[]): string[] => partsIn(roots, [...GM_ONLY, NUMBER]).map(({ label }) => label);
/** The numbers that rise from tokens under `roots`, as they read. */
const numbersIn = (roots: readonly Container[]): string[] => partsIn(roots, [NUMBER]).map((view) => (view.children[0] as Text).text);

/** A map with the hero on it, whose HP is `hp`, seen by the GM and in the players' frame. */
function table(hp: ResourceDefinition): { manager: UIManager; store: ReturnType<typeof createViewAtlasStore>; advance: (ms: number) => void; hurtTo: (current: number) => void; playersFrame: (frame?: Box | null) => Container[] } {
  const { app } = createInMemoryApp({ files: {} });
  const store = createViewAtlasStore(app, 'players-hud');
  store.setState({ persistenceEnabled: false, objects: { ...store.getState().objects, tokens: { hero } } });
  const { ticker, advance } = manualTicker();
  const viewport = Object.assign(new Container(), { options: { ticker, events: { domElement: document.body.createEl('canvas') } } });
  const group = Object.assign(new Container(), { tokenId: 'hero', tokenSize: 62 });
  group.addChild(Object.assign(new Graphics(), { label: 'tokenSprite' }));
  viewport.addChild(group);
  const manager = new UIManager(viewport as unknown as Viewport, store, 'players-hud');
  manager.resourceDefsProvider = () => [hp, { ...STRESS, visibleToPlayers: true }];
  manager.setTokenSpriteProvider(() => group as unknown as TokenGroupContainer);
  manager.createTokenUI('hero', group as unknown as TokenGroupContainer, hero);
  return {
    manager, store, advance,
    hurtTo: (current) => {
      const hurt: Character = { ...hero, resources: { ...hero.resources, hp: { current, max: 38 } } };
      store.setState({ objects: { ...store.getState().objects, tokens: { hero: hurt } } });
      manager.updateTokenUI('hero', hurt);
    },
    playersFrame: (frame = null) => {
      // As the culler leaves a token outside the GM's own view
      group.renderable = frame === null;
      const shown = manager.getPlayerViewLayers(PLAYERS, () => true, frame).filter(({ visible }) => visible).map(({ layer }) => layer);
      for (const layer of shown) layer.visible = true;
      return shown;
    },
  };
}

describe('the players\' picture while the GM works a token\'s HUD', () => {
  it('has none of it: no panel, no buttons, no handles, and no number of hit points they may not see', () => {
    const { manager, store, advance, hurtTo, playersFrame } = table(HP);
    try {
      store.getState().setSelection(['hero']);
      vi.advanceTimersByTime(1000);
      playersFrame();
      hurtTo(9);
      advance(50);
      const ui = manager.getTokenUI('hero')!;
      expect(labelsIn([ui.getContainer(), manager.getControlsUI()!.getContainer()])).toEqual(expect.arrayContaining(['hudPanel', 'valueDelta', 'hudGround']));

      const shown = playersFrame();
      expect(shown).toHaveLength(1);
      expect(labelsIn(shown)).toEqual([]);
      // The GM's own layers are named, so that the players' frame leaves them out
      const left = manager.getPlayerViewLayers(PLAYERS).filter(({ visible }) => !visible).map(({ layer }) => layer);
      expect(left).toEqual(expect.arrayContaining([manager.getUIContainer(), manager.getControlsUI()!.getContainer()]));
      expect(left.some(({ label }) => label === 'tokenHandles')).toBe(true);
    } finally { manager.destroyAll(); }
  });
});

describe('what a token\'s hit points lost, for players who may see them', () => {
  it('rises from it as it does for the GM', () => {
    const { manager, advance, hurtTo, playersFrame } = table(PLAYERS_SEE_HP);
    try {
      playersFrame();
      hurtTo(20);
      expect(numbersIn(playersFrame())).toEqual(['\u22127']);
      expect(numbersIn([manager.getTokenUI('hero')!.getContainer()])).toEqual(['\u22127']);
      advance(1000);
      expect(numbersIn(playersFrame())).toEqual([]);
    } finally { manager.destroyAll(); }
  });

  it('says nothing of a blow that fell while the token was out of their picture', () => {
    const { manager, hurtTo, playersFrame } = table(PLAYERS_SEE_HP);
    try {
      playersFrame();
      playersFrame({ minX: 5000, minY: 5000, maxX: 6000, maxY: 6000 });
      hurtTo(20);
      expect(numbersIn(playersFrame())).toEqual([]);
      hurtTo(18);
      expect(numbersIn(playersFrame())).toEqual(['\u22122']);
    } finally { manager.destroyAll(); }
  });

  it('says nothing when another resource takes the place its name stood for', () => {
    // The online page names a token's gauges by their place in the list it is sent, which moves as more are sent
    const ui = new TokenUIRenderer(undefined, manualTicker().ticker);
    const gauge = (key: string, slot: number): ResourceDefinition => ({ ...PLAYERS_SEE_HP, key, slot });
    const token = (resources: Character['resources']): Character => ({ ...hero, resources });
    try {
      ui.resourceDefsProvider = () => [gauge('bar0', 1)];
      ui.update(token({ bar0: { current: 10, max: 10 } }), 62, PLAYERS);
      ui.resourceDefsProvider = () => [gauge('bar0', 0), gauge('bar1', 1)];
      ui.update(token({ bar0: { current: 4, max: 10 }, bar1: { current: 10, max: 10 } }), 62, PLAYERS);
      expect(numbersIn([ui.getContainer()])).toEqual([]);
    } finally { ui.destroy(); }
  });
});
