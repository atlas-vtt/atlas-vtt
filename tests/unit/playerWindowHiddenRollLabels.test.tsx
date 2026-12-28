// @vitest-environment jsdom
import { act } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/app/atlasViewType', () => ({ ATLAS_VIEW_TYPE: 'atlas-vtt' }));
// jsdom has no WebGL; the 3D panel's case is about what it names, not about the device.
vi.mock('../../src/app/dice3d/stagePool', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../src/app/dice3d/stagePool')>(),
  canShowDice: (): boolean => true,
}));

import type { App } from 'obsidian';
import { DEFAULT_DICE_RULES } from '../../src/app/gameSystems/diceRules';
import { PlayerWindowService } from '../../src/app/services/PlayerWindowService';
import { rollStatblockDice } from '../../src/app/services/statblockRolls';
import type { ViewAtlasState } from '../../src/app/storeFactory';
import { ArmedBonuses } from '../../src/app/statblocks/rollBonuses/armedBonuses';
import { DiceTool } from '../../src/app/tools/DiceTool';
import type { EventEmitter } from '../../src/app/utils/typedEmitter';
import { MAP_A, SCENE_A_TOKENS, VIEW_ID, cardTexts, lastCard, setupPlayerDice } from '../helpers/playerDiceRolls';

afterEach(() => { act(() => PlayerWindowService.getInstance()?.destroy()); vi.restoreAllMocks(); });

const NAMES = /Assassinate|Sneak|Proficiency|Goblin/;
const GOBLIN = 'Bestiary/Goblin Boss.md';

/** An app whose map, the view the player window presents, rolls with the real dice tool on `bus`. */
function mapApp(bus: EventEmitter): App {
  const tool = new DiceTool(bus, () => DEFAULT_DICE_RULES, { random: () => 0.5, rollId: () => 'roll', roller: () => 'GM', onFormulaError: () => undefined });
  const view = { viewId: VIEW_ID, serviceManager: { getToolController: () => ({ getDiceTool: () => tool }) } };
  return { workspace: { getLeavesOfType: () => [{ view }] }, vault: { getFileByPath: () => null } } as unknown as App;
}

/** The goblin boss's statblock, opened for its token on scene A, rolls `formula` for `ability` with Proficiency armed. */
function rollForGoblin(app: App, formula: string, ability: string): void {
  ArmedBonuses.forApp(app).toggle(GOBLIN, 'prof');
  act(() => {
    rollStatblockDice(app, formula, {
      viewId: VIEW_ID, originContext: { viewId: VIEW_ID, mapPath: MAP_A, tokenIds: ['goblin'] }, tokenId: 'goblin', statblockPath: GOBLIN, tokenName: 'Goblin Boss', abilityName: ability,
      bonuses: { key: GOBLIN, armable: new Map([['prof', { label: 'Proficiency', value: 2 }]]) },
    });
  });
}

const reveal = (store: ReturnType<typeof setupPlayerDice>['store']): void => act(() => store.setState({ objects: { tokens: { ...SCENE_A_TOKENS, goblin: { ...SCENE_A_TOKENS.goblin, isHidden: false } } } } as unknown as Partial<ViewAtlasState>));

describe('a roll of a creature hidden from the players, in the player window', () => {
  it('shows its dice and total on the card, and none of the names its statblock gave it', () => {
    const { doc, bus, store } = setupPlayerDice();
    const app = mapApp(bus);
    rollForGoblin(app, '+4', 'Assassinate');
    rollForGoblin(app, '2d6[Sneak Attack]+3', 'Sneak Attack');
    expect(cardTexts(doc)).toHaveLength(2);
    expect(cardTexts(doc)[0]).toContain('17');
    expect(cardTexts(doc).join(' ')).not.toMatch(NAMES);

    reveal(store);
    rollForGoblin(app, '+4', 'Assassinate');
    expect(lastCard(doc)?.textContent).toMatch(/Assassinate/);
    expect(lastCard(doc)?.textContent).toMatch(/Proficiency/);
  });

  it('throws 3D dice that name none of them', () => {
    const { doc, bus } = setupPlayerDice('full');
    const app = mapApp(bus);
    rollForGoblin(app, '+4', 'Assassinate');
    const panel = doc.querySelector('.atlas-dice-roll');
    expect(panel).not.toBeNull();
    expect(panel?.outerHTML).not.toMatch(NAMES);
  });

  it('keeps what a toolbar roll\'s roller wrote', () => {
    const { doc, bus } = setupPlayerDice();
    const tool = new DiceTool(bus, () => DEFAULT_DICE_RULES, { random: () => 0.5, rollId: () => 'roll', roller: () => 'GM', onFormulaError: () => undefined });
    act(() => void tool.rollDice('1d20+2[Stealth]', { type: 'toolbar', abilityName: 'Sneaking' }));
    expect(lastCard(doc)?.textContent).toMatch(/Sneaking/);
    expect(lastCard(doc)?.textContent).toMatch(/Stealth/);
  });
});
