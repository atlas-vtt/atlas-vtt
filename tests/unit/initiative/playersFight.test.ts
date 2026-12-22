// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { turnBannerOf } from '../../../src/app/initiative/banner/turnBanner';
import { fightForPlayers } from '../../../src/app/initiative/playersFight';
import { playerInitiativeList } from '../../../src/app/services/playerInitiativeList';
import { createViewAtlasStore, type ViewAtlasStore } from '../../../src/app/storeFactory';
import type { TokenEntity } from '../../../src/app/types';
import type { InitiativeRules } from '../../../src/app/types/initiativeRulesTypes';
import type { InitiativeState } from '../../../src/app/types/initiativeTypes';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

/** The next deck, card by card as it is dealt; shuffled where a test sets none. */
const dealt = vi.hoisted((): { deck: number[] | null } => ({ deck: null }));
vi.mock('../../../src/app/initiative/initiativeDice', async (load) => {
  const real = await load<typeof import('../../../src/app/initiative/initiativeDice')>();
  return { ...real, shuffledDeck: (...args: Parameters<typeof real.shuffledDeck>) => dealt.deck ?? real.shuffledDeck(...args) };
});

const NO_RULES = { lookup: null, presets: [] };

/** A fight between `names` in that order, on Atlas's own store; those named with a `?` are hidden from the players. */
function fight(names: readonly string[], rules?: InitiativeRules, sides: Readonly<Record<string, string>> = {}, deck?: (store: ViewAtlasStore) => number[]): ViewAtlasStore {
  const store = createViewAtlasStore(createInMemoryApp().app, `players-fight-${names.join('')}`);
  const tokens: Record<string, TokenEntity> = {};
  for (const written of names) {
    const name = written.replace('?', '');
    tokens[name] = { id: name, kind: 'token', x: 0, y: 0, imagePath: `${name}.png`, ...(written.endsWith('?') && { isHidden: true }), ...(sides[name] && { side: sides[name] }) } as TokenEntity;
    store.getState().addToInitiative({ tokenId: name, name, initiative: 0, initiativeModifier: 0, imagePath: '', isNPC: true });
  }
  store.setState((state) => ({ persistenceEnabled: false, mapLoaded: true, objects: { ...state.objects, tokens } }));
  if (deck) dealt.deck = deck(store);
  store.getState().startCombat(rules);
  dealt.deck = null;
  return store;
}

const id = (store: ViewAtlasStore, name: string): string => store.getState().initiative.entries.find((entry) => entry.name === name)!.id;
/** What players are shown: the round, who holds the turn, and the order. */
function shown(store: ViewAtlasStore): string {
  const list = playerInitiativeList(store.getState(), NO_RULES);
  const holder = list.bySides ? list.sides.filter((side) => side.active).map((side) => side.id).join('+') : list.combatants.find(({ entry }) => entry.isActive)?.entry.name;
  return `${list.round} ${holder ?? '-'} [${list.combatants.map(({ entry }) => `${entry.name}${entry.card ?? ''}${entry.sitsOut ? '*' : ''}`).join(' ')}]`;
}
const next = (store: ViewAtlasStore): string => { store.getState().nextTurn(); return shown(store); };

describe('the fight as players are shown it while somebody hidden acts', () => {
  it('stays at the last turn they saw, over the start of a round too, until the next one they see', () => {
    const store = fight(['a', 'b', 'ghost?', 'wisp?']);
    expect(shown(store)).toBe('1 a [a b]');
    expect([next(store), next(store), next(store), next(store), next(store)]).toEqual(['1 b [a b]', '1 b [a b]', '1 b [a b]', '2 a [a b]', '2 b [a b]']);

    const first = fight(['ghost?', 'a', 'b']);
    // The fight begins with a hidden turn: for the players it begins with the first one they see
    expect([shown(first), next(first), next(first), next(first), next(first)]).toEqual(['0 - [a b]', '1 a [a b]', '1 b [a b]', '1 b [a b]', '2 a [a b]']);
  });

  it('is the fight itself while they see who acts, and leaves nothing in the scene\'s file then', () => {
    const store = fight(['a', 'ghost?', 'b']);
    expect(store.getState().initiative).not.toHaveProperty('seenTurn');
    store.getState().nextTurn();
    expect(store.getState().initiative.seenTurn).toEqual({ round: 1, holder: id(store, 'a') });
    store.getState().nextTurn();
    expect(store.getState().initiative).not.toHaveProperty('seenTurn');
  });

  it('follows the GM back over a hidden turn as it does on', () => {
    const store = fight(['a', 'ghost?', 'b']);
    next(store);
    next(store);
    const back = (): string => { store.getState().previousTurn(); return shown(store); };
    expect([back(), back()]).toEqual(['1 b [a b]', '1 a [a b]']);
  });

  it('gives the turn to nobody else once its holder is gone or hidden, and shows one who delays as acting still', () => {
    const leaving = fight(['a', 'ghost?', 'b']);
    next(leaving);
    leaving.getState().removeFromInitiative(id(leaving, 'a'));
    expect(shown(leaving)).toBe('1 - [b]');
    expect(next(leaving)).toBe('1 b [b]');

    const delaying = fight(['a', 'ghost?', 'b']);
    delaying.getState().delayInitiativeTurn(id(delaying, 'a'));
    expect(shown(delaying)).toBe('1 a [a b]');
    expect(playerInitiativeList(delaying.getState(), NO_RULES).combatants.some(({ entry }) => entry.delayed)).toBe(false);
    expect(next(delaying)).toBe('1 b [a b]');
    expect(playerInitiativeList(delaying.getState(), NO_RULES).combatants.map(({ entry }) => entry.delayed === true)).toEqual([true, false]);

    // The last of the round vanishes in its own turn: no other's begins, nor another round
    const hiding = fight(['a', 'b']);
    next(hiding);
    hiding.getState().updateToken('b', { isHidden: true });
    expect(shown(hiding)).toBe('1 - [a]');
    expect(next(hiding)).toBe('2 a [a]');
  });

  it('never goes back to an earlier turn once a hidden combatant that acts was shown or deleted', () => {
    const revealed = fight(['a', 'ghost?', 'b']);
    next(revealed);
    revealed.getState().updateToken('ghost', { isHidden: false });
    expect(shown(revealed)).toBe('1 ghost [a ghost b]');
    expect(revealed.getState().initiative).not.toHaveProperty('seenTurn');
    revealed.getState().updateToken('ghost', { isHidden: true });
    expect(shown(revealed)).toBe('1 - [a b]');

    const deleted = fight(['a', 'ghost?', 'b']);
    next(deleted);
    deleted.getState().removeObjects(['ghost']);
    expect(shown(deleted)).toBe('1 b [a b]');
    deleted.getState().updateToken('b', { isHidden: true });
    expect(shown(deleted)).toBe('1 - [a]');
  });

  it('that began with a hidden turn stands as before its start: no turn, no dealt cards in the order they brought, no rolls', () => {
    const cards = fight(['ghost?', 'a', 'b', 'c'], { mode: 'cards', roll: '1d20', firstSide: 'players' }, {}, (store) => {
      // The dealt cards put the hidden one first and turn the others round
      const { entries } = store.getState().initiative;
      const order = ['ghost', 'c', 'b', 'a'];
      const card = (name: string): number => order.indexOf(name) + 1;
      return entries.map(({ name }) => card(name));
    });
    expect(cards.getState().initiative.entries.map(({ name }) => name)).toEqual(['ghost', 'c', 'b', 'a']);
    expect(shown(cards)).toBe('0 - [a b c]');
    expect(next(cards)).toBe('1 c [c2 b3 a4]');
  });

  it('shows the one who acted before a hidden combatant that acts now', () => {
    const store = fight(['ghost?', 'a', 'b']);
    store.getState().delayInitiativeTurn(id(store, 'ghost'));
    expect(shown(store)).toBe('1 a [a b]');
    next(store);
    store.getState().actNowInInitiative(id(store, 'ghost'));
    expect(shown(store)).toBe('1 b [a b]');
    expect(next(store)).toBe('1 b [a b]');
  });

  it('keeps the marks and the cards of the round they see until its next turn', () => {
    const marked = fight(['a', 'b', 'ghost?']);
    marked.getState().setInitiativeSitsOut(id(marked, 'b'), true);
    expect(next(marked)).toBe('1 a [a b*]');
    // The hidden one leads the next round: its marks cleared for the GM alone
    marked.getState().moveToFront(id(marked, 'ghost'));
    expect(next(marked)).toBe('1 a [a b*]');

    const cards = fight(['a', 'b', 'ghost?'], { mode: 'cards', roll: '1d20', firstSide: 'players', dealEachRound: true });
    for (let turn = 0; turn < 12; turn++) {
      const before = shown(cards);
      const { round } = cards.getState().initiative;
      const after = next(cards);
      const holder = cards.getState().initiative.entries.find((entry) => entry.isActive)!;
      if (holder.name === 'ghost') expect(after, `turn ${turn}, round ${round}`).toBe(before);
      else expect(after).toContain(`${cards.getState().initiative.round} ${holder.name}`);
    }
  });

  it('by sides passes over a side players only see defeated on, and never names one they see nobody on', () => {
    const rules: InitiativeRules = { mode: 'sides', roll: '1d20', firstSide: 'players', sides: [{ id: 'players' }, { id: 'side-abc123', name: 'Ambushers' }, { id: 'opponents' }] };
    const store = fight(['hero', 'ogre', 'spy?'], rules, { hero: 'players', ogre: 'opponents', spy: 'side-abc123' });
    expect(shown(store)).toBe('1 players [hero ogre]');
    expect(next(store)).toBe('1 players [hero ogre]');
    expect(next(store)).toBe('1 opponents [hero ogre]');
    expect(playerInitiativeList(store.getState(), NO_RULES).sides.map((side) => side.id)).toEqual(['players', 'opponents']);
    // Equal rolls act at once: the named side they see nobody on is not in that turn either
    store.setState((draft: { initiative: InitiativeState }) => { Object.assign(draft.initiative.sides!, { roll: '1d6', active: 'side-abc123', rolls: { 1: { players: 5, 'side-abc123': 5, opponents: 2 } } }); });
    expect(shown(store)).toBe('1 players [hero ogre]');
    expect(turnBannerOf(null, fightForPlayers(store.getState()), store.getState().objects.tokens, { kind: 'players', showNames: true, mapShowsNameplates: true })?.title).toBe('Players');
    // Opponents nobody is seen of still have their side's turn: the GM may track only the players
    const alone = fight(['hero', 'spy?'], { mode: 'sides', roll: '1d20', firstSide: 'players' }, { hero: 'players' });
    expect(next(alone)).toBe('1 opponents [hero]');
  });
});
