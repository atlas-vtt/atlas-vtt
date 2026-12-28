// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import type { PlayerRoll, RollAsk } from '../../../../src/app/online/protocol/index.ts';
import type { ObservedStore, SceneState } from '../../../../src/app/online/gm/atlasView.ts';
import { setStatblockGate } from '../../../../src/app/online/gm/book/statblockGate.ts';
import { TOKEN_INTERVAL_MS } from '../../../../src/app/online/gm/TokenShare.ts';
import { holdRoll } from '../../../../src/app/dice3d/rollsInFlight';
import type { ResolvedStatblock } from '../../../../src/app/statblocks/model/resolvedTypes';
import { createViewAtlasStore, type ViewAtlasStore } from '../../../../src/app/storeFactory';
import { anotherTurnOf, initiativeEntryForToken } from '../../../../src/app/stores/initiativeEntries';
import type { TokenEntity } from '../../../../src/app/types';
import type { ViewState } from '../../../../src/app/types/viewState';
import { createInMemoryApp } from '../../../mocks/inMemoryVault';
import type { InitiativeRules } from '../../../../src/app/types/initiativeRulesTypes';
import type { WorkspaceLeaf } from 'obsidian';
import { initiativeFromFile, initiativeToFile } from '../../../../src/app/initiative/initiativeFile';
import { PresentedStore } from '../../../../src/app/online/gm/presentedStore.ts';
import { FakeTabs } from './fakeTable.ts';
import { fakeLayers } from './fakeAtlasTab.ts';
import { boundOwnership } from './fakeSeats.ts';
import { GENERIC_SOURCE } from './gmLighting.ts';
import { DICE_TOOL, realDice, type DiceToolClass, type RealDice } from './realDice.ts';
import { sceneState, shareHarness, token, type ShareHarness } from './shareHarness.ts';

const { DiceTool } = (await import(/* @vite-ignore */ DICE_TOOL)) as { DiceTool: DiceToolClass };
const ANA = 'a'.repeat(20);
const CAVE = 'Scenes/Cave.atlasmap';
const HALL = 'Scenes/Hall.atlasmap';

interface Table extends ShareHarness, RealDice {
  readonly store: ViewAtlasStore;
  /** Ana rolls for her hero. */
  roll(changes: Partial<PlayerRoll>): Promise<void>;
  /** The GM opens another scene in the shared view, where a lich waits for its number under the hero's turn id, as in a copy of the scene; returns the way back to the presented scene as it was saved. */
  leave(): () => void;
  /** The GM shows players that other scene. */
  presentOther(): void;
  /** Each combatant: its number (a dash for none) and whose roll it is. */
  tracker(): string[];
}

/** Ana's hero and an ogre wait for their numbers on Atlas's own store; every d20 shows a 10. */
async function table(): Promise<Table> {
  const store = createViewAtlasStore(createInMemoryApp().app, 'player-initiative');
  store.getState().setPersistenceEnabled(false);
  const tokens: Record<string, TokenEntity> = {
    hero: token('hero', { kind: 'character', name: 'Hero', x: 105, statblockPath: 'Hero.md' } as Partial<TokenEntity>), ogre: token('ogre', { x: 315 }),
  };
  store.setState((state) => ({ ...sceneState(), objects: { ...state.objects, tokens }, initiativeTrackerOpen: true }) as Partial<ViewState>);
  for (const id of ['ogre', 'hero']) store.getState().addToInitiative(initiativeEntryForToken(tokens[id]!));
  const owners = boundOwnership([{ id: ANA, name: 'Ana' }]);
  owners.welcome([{ id: ANA, name: 'Ana' }]);
  owners.give(['hero'], {}, ANA);
  const heroTurn = store.getState().initiative.entries.find(({ tokenId }) => tokenId === 'hero')!.id;
  const tabs = new FakeTabs(CAVE);
  const real = new PresentedStore(store as unknown as ObservedStore, { leaf: {} as WorkspaceLeaf, tabs, tabId: tabs.getState().activeTabId ?? '', filePath: CAVE, name: 'Cave' }, () => undefined);
  const share = shareHarness(real.getState() as SceneState, new Map([['maps/cave.webp', new Uint8Array([1])]]), owners, real);
  const atlas = realDice(DiceTool, { defaultRoll: '1d20', crit: 'natural' }, () => 9.5 / 20);
  share.dice = atlas.dice;
  share.settings = { ...share.settings, playersRollInitiative: true };
  share.nameOf = (player) => (player === ANA ? 'Ana' : null);
  share.pages.join(ANA);
  share.share.start();
  await share.settle();
  await share.advance(TOKEN_INTERVAL_MS);
  const page = share.pages.of(ANA);
  return Object.assign(share, atlas, {
    store,
    roll: async (changes: Partial<PlayerRoll>) => {
      await share.advance(2000);
      const mine = page.last('mine');
      share.share.receive(ANA, { t: 'roll', scene: mine?.scene ?? '', formula: '+2', token: mine?.tokens[0] ?? null, ...changes });
      await share.settle();
    },
    presentOther: () => real.present({ leaf: {} as WorkspaceLeaf, tabs, tabId: tabs.getState().activeTabId ?? '', filePath: HALL, name: 'Hall' }),
    leave: () => {
      // Atlas switches the tab first, then saves the scene and loads the other
      tabs.activate(HALL);
      const { mapPath, objects, initiative } = store.getState();
      const lich = token('lich', { x: 105 });
      store.setState({ mapPath: HALL, objects: { ...objects, tokens: { lich } }, initiative: { ...initiative, entries: [{ ...initiativeEntryForToken(lich), id: heroTurn }] } } as Partial<ViewState>);
      return () => {
        tabs.activate(CAVE);
        // As its file keeps it, which holds no dice in the air
        store.setState({ mapPath, objects, initiative: initiativeFromFile(initiativeToFile(initiative)) } as Partial<ViewState>);
      };
    },
    tracker: () => store.getState().initiative.entries.map((entry) => `${entry.tokenId} ${entry.awaitingInitiative ? '-' : entry.initiative}${entry.rolledBy ? ` ${entry.rolledBy}` : ''}`),
  });
}

afterEach(() => setStatblockGate(null));

describe('a player\'s initiative roll and the tracker', () => {
  it('gives their waiting combatant its number, says whose roll it is and sorts by it', async () => {
    const gm = await table();
    await gm.roll({ flavor: 'Longsword' });
    expect(gm.tracker()).toEqual(['ogre -', 'hero -']);
    await gm.roll({ flavor: 'Initiative' });
    expect(gm.tracker()).toEqual(['hero 12 Ana', 'ogre -']);
    // What it added breaks ties, as a roll of the GM's does
    expect(gm.store.getState().initiative.entries[0]).toMatchObject({ rolledModifier: 2 });
  });

  it('waits for its scene where the GM works on another meanwhile, counts once and writes nothing into that one', async () => {
    const gm = await table();
    const cave = gm.store.getState();
    gm.store.getState().askForInitiative(cave.initiative.entries.filter(({ tokenId }) => tokenId === 'hero').map(({ id }) => id));
    await gm.advance(TOKEN_INTERVAL_MS);
    const ask = gm.pages.of(ANA).last('mine')?.asks?.[0];
    const back = gm.leave();
    expect(gm.tracker()).toEqual(['lich -']);
    gm.share.receive(ANA, { t: 'roll-answer', scene: gm.pages.of(ANA).last('mine')?.scene ?? '', ask: ask?.id ?? '' });
    await gm.roll({ flavor: 'Initiative', formula: '+9' });
    await gm.advance(2000);
    expect(gm.rolled.map(({ formula }) => formula)).toEqual(['1d20', '1d20+9']);
    expect(gm.tracker()).toEqual(['lich -']);
    // Answered, it is asked no more though the tracker does not have it yet
    expect(gm.pages.of(ANA).last('mine')?.asks).toBeUndefined();
    back();
    await gm.advance(100);
    expect(gm.tracker()).toEqual(['hero 10 Ana', 'ogre -']);
  });

  it.each([['while the GM is on another scene', true], ['once the GM is back', false]])('is not lost where its dice land %s', async (_when, away) => {
    const gm = await table();
    const landings: (() => void)[] = [];
    gm.dice!.on('dice-rolled', (result) => void landings.push(holdRoll(result.id)));
    await gm.roll({ flavor: 'Initiative' });
    const back = gm.leave();
    if (away) landings.pop()?.();
    await gm.advance(100);
    expect(gm.tracker()).toEqual(['lich -']);
    back();
    await gm.advance(100);
    landings.pop()?.();
    expect(gm.tracker()).toEqual(['hero 12 Ana', 'ogre -']);
  });

  it.each([['called off', '-'], ['typed over', '4']])('stays %s where the GM did that back on the scene, before the dice land', async (how, left) => {
    const gm = await table();
    const landings: (() => void)[] = [];
    gm.dice!.on('dice-rolled', (result) => void landings.push(holdRoll(result.id)));
    await gm.roll({ flavor: 'Initiative' });
    gm.leave()();
    await gm.advance(100);
    const hero = gm.store.getState().initiative.entries.find(({ tokenId }) => tokenId === 'hero')!;
    if (how === 'called off') gm.store.getState().resetInitiativeNumbers();
    else gm.store.getState().updateInitiativeEntry(hero.id, { initiative: 4 });
    landings.pop()?.();
    await gm.advance(100);
    expect(gm.tracker()).toContain(`hero ${left}`);
  });

  it('counts once where the player rolls again as the GM is back, and is written into no copy of the scene the GM shows players instead', async () => {
    const gm = await table();
    const landings: (() => void)[] = [];
    gm.dice!.on('dice-rolled', (result) => void landings.push(holdRoll(result.id)));
    await gm.roll({ flavor: 'Initiative' });
    const back = gm.leave();
    gm.presentOther();
    landings[0]?.();
    await gm.advance(100);
    expect(gm.tracker()).toEqual(['lich -']);
    back();
    await gm.roll({ flavor: 'Initiative', formula: '+9' });
    landings.forEach((land) => land());
    await gm.advance(100);
    expect(gm.tracker()).toEqual(['hero 12 Ana', 'ogre -']);
  });

  it('is dropped where the GM called it off before going to another scene', async () => {
    const gm = await table();
    const landings: (() => void)[] = [];
    gm.dice!.on('dice-rolled', (result) => void landings.push(holdRoll(result.id)));
    await gm.roll({ flavor: 'Initiative' });
    gm.store.getState().resetInitiativeNumbers();
    const back = gm.leave();
    landings.pop()?.();
    back();
    await gm.advance(100);
    expect(gm.tracker()).toEqual(['ogre -', 'hero -']);
  });

  it('counts once: rolling again changes nothing, and the GM\'s own number stands and is the GM\'s', async () => {
    const gm = await table();
    await gm.roll({ flavor: 'Initiative' });
    await gm.roll({ flavor: 'Initiative', formula: '+9' });
    expect(gm.tracker()).toEqual(['hero 12 Ana', 'ogre -']);
    const [hero] = gm.store.getState().initiative.entries;
    // The number left as it was (a field opened and closed) is still Ana's
    gm.store.getState().updateInitiativeEntry(hero!.id, { initiative: 12 });
    expect(gm.tracker()[0]).toBe('hero 12 Ana');
    gm.store.getState().updateInitiativeEntry(hero!.id, { initiative: 4 });
    expect(gm.tracker()[0]).toBe('hero 4');
  });

  it('names its player until the fight is over, so a scene passed on names nobody', async () => {
    const gm = await table();
    await gm.roll({ flavor: 'Initiative' });
    gm.store.getState().startCombat();
    expect(gm.tracker()[0]).toBe('hero 12 Ana');
    gm.store.getState().endCombat();
    expect(gm.tracker()[0]).toBe('hero 12');
  });

  it('waits for the dice to land, and leaves a number the GM typed meanwhile', async () => {
    const gm = await table();
    const landings: (() => void)[] = [];
    gm.dice!.on('dice-rolled', (result) => void landings.push(holdRoll(result.id)));
    await gm.roll({ flavor: 'Initiative' });
    expect(gm.tracker()).toEqual(['ogre -', 'hero -']);
    landings.pop()?.();
    expect(gm.tracker()).toEqual(['hero 12 Ana', 'ogre -']);
  });

  it('reads the field the statblock keeps initiative in by its label, and no other', async () => {
    const statblock = { meanings: { initiative: 'ini_bonus' }, template: { fields: [{ key: 'ini_bonus', label: 'Tempo', type: 'number' }, { key: 'dex', label: 'Dexterity', type: 'number' }] } } as unknown as ResolvedStatblock;
    setStatblockGate({ libraryStatblock: () => null, read: async (path) => (path === 'Hero.md' ? statblock : null), write: async () => ({ applied: [], conflicts: [], problem: null }), onChange: () => () => undefined });
    const gm = await table();
    await gm.roll({ flavor: 'Dexterity' });
    expect(gm.tracker()).toEqual(['ogre -', 'hero -']);
    await gm.roll({ flavor: 'Tempo' });
    expect(gm.tracker()).toEqual(['hero 12 Ana', 'ogre -']);
  });

  it('stays out of the tracker with the GM\'s switch off, for a token that is not theirs, and rolled where the GM does not see it', async () => {
    const gm = await table();
    await gm.roll({ flavor: 'Initiative', mode: 'self' });
    await gm.roll({ flavor: 'Initiative', token: gm.pages.of(ANA).tokens.find((shared) => shared.x === 315)?.id ?? '' });
    gm.settings = { ...gm.settings, playersRollInitiative: false };
    await gm.roll({ flavor: 'Initiative' });
    expect(gm.rolled).toHaveLength(2);
    expect(gm.tracker()).toEqual(['ogre -', 'hero -']);
  });
});

describe('the initiative the GM asks a player for', () => {
  const heroes = (gm: Table): { id: string; asked?: { id: string } }[] => gm.store.getState().initiative.entries.filter(({ tokenId }) => tokenId === 'hero');
  /** The GM asks for each turn of the hero, whose modifiers they set to `modifiers`. */
  const ask = (gm: Table, ...modifiers: number[]): void => {
    heroes(gm).forEach(({ id }, at) => gm.store.getState().updateInitiativeEntry(id, { initiativeModifier: modifiers[at] ?? 0, modifierByHand: true }));
    gm.store.getState().askForInitiative(heroes(gm).map(({ id }) => id));
  };
  /** What Ana is asked for now. */
  const told = async (gm: Table): Promise<readonly RollAsk[]> => {
    await gm.advance(TOKEN_INTERVAL_MS);
    return gm.pages.of(ANA).last('mine')?.asks ?? [];
  };
  const answer = async (gm: Table, id: string, extra: object = {}): Promise<void> => {
    await gm.advance(2000);
    gm.share.receive(ANA, { t: 'roll-answer', scene: gm.pages.of(ANA).last('mine')?.scene ?? '', ask: id, ...extra });
    await gm.settle();
  };
  /** The dice of the next rolls stay in the air until the returned function lets them land. */
  function inTheAir(gm: Table): () => void {
    const landings: (() => void)[] = [];
    gm.dice!.on('dice-rolled', (result) => void landings.push(holdRoll(result.id)));
    return () => landings.splice(0).forEach((land) => land());
  }

  it('is rolled as the GM asked it, in the open, whatever else the page sends, and is told no more', async () => {
    const gm = await table();
    ask(gm, 5);
    const [asked] = await told(gm);
    expect(asked).toEqual({ id: asked!.id, formula: '1d20+5' });
    await answer(gm, asked!.id, { formula: '1d20+99', advantage: 'advantage', mode: 'self', preset: 'row-1', request: { id: 'x', index: 0 }, token: null });
    expect(gm.rolled).toHaveLength(1);
    expect(gm.rolled[0]).toMatchObject({ total: 15, source: { tokenId: 'hero', abilityName: 'Initiative' } });
    expect(gm.rolled[0]?.rolls).toHaveLength(1);
    expect(gm.tracker()).toEqual(['hero 15 Ana', 'ogre -']);
    expect(await told(gm)).toEqual([]);
    // Answered once more, nothing is rolled
    await answer(gm, asked!.id);
    expect(gm.rolled).toHaveLength(1);
  });

  it('is answered by its own player alone, and by its id alone', async () => {
    const gm = await table();
    const [ogre] = gm.store.getState().initiative.entries;
    gm.store.getState().askForInitiative([ogre!.id]);
    await answer(gm, gm.store.getState().initiative.entries[0]!.asked!.id);
    await answer(gm, 'ask_none');
    expect(gm.rolled).toEqual([]);
    expect(await told(gm)).toEqual([]);
  });

  it('is asked for each turn of a combatant apart, also where only its second turn is asked', async () => {
    const gm = await table();
    gm.store.getState().addToInitiative(anotherTurnOf(gm.store.getState().initiative.entries[1]!));
    ask(gm, 1, 2);
    const [first, second] = await told(gm);
    expect(first!.id).not.toBe(second!.id);
    await answer(gm, second!.id);
    await answer(gm, first!.id);
    expect(gm.tracker()).toEqual(['hero 12 Ana', 'hero 11 Ana', 'ogre -']);

    gm.store.getState().resetInitiativeNumbers();
    const last = heroes(gm)[1]!;
    gm.store.getState().updateInitiativeEntry(last.id, { initiativeModifier: 7 });
    gm.store.getState().askForInitiative([last.id]);
    await answer(gm, (await told(gm))[0]!.id);
    expect(gm.store.getState().initiative.entries.find(({ id }) => id === last.id)?.initiative).toBe(17);
  });

  it('is answered by a roll of the initiative on their sheet too', async () => {
    const gm = await table();
    ask(gm, 5);
    await gm.roll({ flavor: 'Initiative' });
    expect(gm.tracker()).toEqual(['hero 12 Ana', 'ogre -']);
    expect(await told(gm)).toEqual([]);
  });

  it('stands no more with the switch off, by sides, by cards, for a combatant hidden from players or once the fight is over', async () => {
    const gm = await table();
    ask(gm);
    const [asked] = await told(gm);
    const stands = async (): Promise<boolean> => {
      gm.atlasChanged();
      const still = (await told(gm)).length > 0;
      await answer(gm, asked!.id);
      if (!still) expect(gm.rolled).toEqual([]);
      return still;
    };
    const settings = gm.settings;
    gm.settings = { ...settings, playersRollInitiative: false };
    expect(await stands()).toBe(false);
    gm.settings = settings;
    const hero = heroes(gm)[0]!.id;
    gm.store.getState().updateInitiativeEntry(hero, { hiddenFromPlayers: true });
    expect(await stands()).toBe(false);
    gm.store.getState().updateInitiativeEntry(hero, { hiddenFromPlayers: undefined });
    for (const mode of ['sides', 'cards'] as const) {
      gm.store.getState().startCombat({ mode, roll: '1d20', firstSide: 'players' });
      expect(await stands(), mode).toBe(false);
      gm.store.setState((draft: Pick<ViewState, 'initiative'>) => { delete draft.initiative.sides; delete draft.initiative.cards; });
    }
    expect((await told(gm)).length).toBe(1);
    gm.store.getState().endCombat();
    expect(await stands()).toBe(false);
    expect(heroes(gm)[0]).not.toHaveProperty('asked');
  });

  it('is told and rolled by the rules the map plays by at that moment, with what the statblock holds where they look', async () => {
    const gm = await table();
    const dice = (roll: string, field?: string): InitiativeRules => ({ mode: 'turn-order', roll, firstSide: 'players', ...(field !== undefined && { modifier: { field } }) });
    let initiative = dice('1d20', 'speed');
    const plays = async (rules: InitiativeRules): Promise<void> => {
      initiative = rules;
      gm.atlasChanged();
      await gm.settle();
    };
    gm.statblocks.set('Hero.md', { fields: { speed: 3, wits: -1 } });
    gm.layers = fakeLayers({
      app: createInMemoryApp().app, state: () => gm.state(), source: GENERIC_SOURCE, bounds: { width: 2000, height: 2000 },
      collections: { getCollectionForMap: () => 'dungeon', getCollectionSettings: () => ({ conditions: [], initiative }) },
    });
    gm.store.getState().askForInitiative(heroes(gm).map(({ id }) => id));
    const [asked] = await told(gm);
    expect(asked?.formula).toBe('1d20+3');
    await plays(dice('2d6', 'wits'));
    expect(await told(gm)).toEqual([{ id: asked!.id, formula: '2d6-1' }]);

    // The GM works on another scene: what is asked stays as it was
    const layers = gm.layers;
    gm.layers = null;
    gm.atlasChanged();
    expect(await told(gm)).toEqual([{ id: asked!.id, formula: '2d6-1' }]);
    gm.layers = layers;

    // Another rule still on its way to the page counts for the answer
    initiative = dice('1d20', 'speed');
    await answer(gm, asked!.id);
    expect(gm.rolled.map(({ formula }) => formula)).toEqual(['1d20+3']);
    expect(gm.tracker()[0]).toBe('hero 13 Ana');
  });

  it('follows the statblock as the GM edits it, and waits for one not read yet', async () => {
    const gm = await table();
    let edited = (_path: string | null): void => undefined;
    setStatblockGate({ libraryStatblock: () => null, read: async () => null, write: async () => ({ applied: [], conflicts: [], problem: null }), onChange: (listener) => ((edited = listener), () => undefined) });
    gm.store.getState().askForInitiative(heroes(gm).map(({ id }) => id));
    gm.statblocks.set('Hero.md', { fields: { initiative: 2 }, meanings: { initiative: 'initiative' } });
    expect((await told(gm)).map(({ formula }) => formula)).toEqual(['1d20+2']);
    gm.statblocks.set('Hero.md', { fields: { initiative: 4 }, meanings: { initiative: 'initiative' } });
    edited('Hero.md');
    gm.atlasChanged();
    await gm.settle();
    expect((await told(gm)).map(({ formula }) => formula)).toEqual(['1d20+4']);
  });

  it.each([
    ['the numbers are reset', (gm: Table) => gm.store.getState().resetInitiativeNumbers(), 'hero -'],
    ['the fight ends', (gm: Table) => gm.store.getState().endCombat(), 'hero -'],
    ['the GM\'s switch goes off', (gm: Table) => { gm.settings = { ...gm.settings, playersRollInitiative: false }; }, 'hero -'],
    ['a fight by sides begins', (gm: Table) => gm.store.getState().startCombat({ mode: 'sides', roll: '1d20', firstSide: 'players' }), 'hero -'],
    ['the GM types a number', (gm: Table) => gm.store.getState().updateInitiativeEntry(heroes(gm)[0]!.id, { initiative: 3 }), 'hero 3'],
  ])('fills nothing in where %s while its dice fly', async (_what, change, expected) => {
    for (const roll of ['asked', 'own'] as const) {
      const gm = await table();
      if (roll === 'asked') ask(gm);
      const land = inTheAir(gm);
      if (roll === 'asked') await answer(gm, (await told(gm))[0]!.id);
      else await gm.roll({ flavor: 'Initiative' });
      expect(gm.rolled).toHaveLength(1);
      // While they fly nothing is asked, and the GM's asking everyone again leaves this throw its claim
      expect(await told(gm)).toEqual([]);
      ask(gm, 9);
      expect(await told(gm)).toEqual([]);
      change(gm);
      land();
      expect(gm.tracker(), roll).toContain(expected);
      expect(heroes(gm)[0], roll).not.toHaveProperty('asked');
    }
  });
});
