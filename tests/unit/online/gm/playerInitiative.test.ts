// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import type { PlayerRoll } from '../../../../src/app/online/protocol/index.ts';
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
import { boundOwnership } from './fakeSeats.ts';
import { DICE_TOOL, realDice, type DiceToolClass, type RealDice } from './realDice.ts';
import { sceneState, shareHarness, token, type ShareHarness } from './shareHarness.ts';

const { DiceTool } = (await import(/* @vite-ignore */ DICE_TOOL)) as { DiceTool: DiceToolClass };
const ANA = 'a'.repeat(20);

interface Table extends ShareHarness, RealDice {
  readonly store: ViewAtlasStore;
  /** Ana rolls for her hero. */
  roll(changes: Partial<PlayerRoll>): Promise<void>;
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
  const real = store as unknown as ObservedStore;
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
  it('is rolled as the GM asked it, whatever the page sends, and told no more once it is', async () => {
    const gm = await table();
    const [, hero] = gm.store.getState().initiative.entries;
    gm.store.getState().askForInitiative(new Map([[hero!.id, '1d20+5']]));
    await gm.roll({ formula: '1d20+99', initiative: true });
    expect(gm.tracker()).toEqual(['hero 15 Ana', 'ogre -']);
    await gm.advance(TOKEN_INTERVAL_MS);
    expect(gm.pages.of(ANA).last('mine')).not.toHaveProperty('asks');
    // Asked no more, it is a roll like any other
    await gm.roll({ formula: '1d20+99', initiative: true, flavor: 'Luck' });
    expect(gm.rolled.at(-1)?.total).toBe(109);
    expect(gm.tracker()).toEqual(['hero 15 Ana', 'ogre -']);
  });

  it('is shown the GM where the player rolls for themselves alone', async () => {
    const gm = await table();
    gm.store.getState().askForInitiative(new Map([[gm.store.getState().initiative.entries[1]!.id, '1d2+5']]));
    await gm.roll({ initiative: true, mode: 'self' });
    expect(gm.logged.at(-1)).toMatchObject({ mode: 'gm', flavor: 'Initiative' });
    expect(gm.tracker()[0]).toMatch(/^hero [67] Ana$/);
  });

  it('is asked for each turn of a combatant that has several, one after the other', async () => {
    const gm = await table();
    const hero = gm.store.getState().initiative.entries[1]!;
    gm.store.getState().addToInitiative(anotherTurnOf(hero));
    const heroes = gm.store.getState().initiative.entries.filter(({ tokenId }) => tokenId === 'hero');
    gm.store.getState().askForInitiative(new Map(heroes.map(({ id }, at) => [id, `1d20+${at + 1}`])));
    await gm.roll({ initiative: true });
    await gm.roll({ initiative: true });
    expect(gm.tracker()).toEqual(['hero 12 Ana', 'hero 11 Ana', 'ogre -']);
  });
});
