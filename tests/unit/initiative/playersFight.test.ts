// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { fightForPlayers, playerInitiativeList } from '../../../src/app/services/playerInitiativeList';
import { createViewAtlasStore, type ViewAtlasStore } from '../../../src/app/storeFactory';
import type { TokenEntity } from '../../../src/app/types';
import type { InitiativeRules } from '../../../src/app/types/initiativeRulesTypes';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

const NO_RULES = { lookup: null, presets: [] };

/** A fight between `names` in that order, on Atlas's own store; those named with a `?` are hidden from the players. */
function fight(names: readonly string[], rules?: InitiativeRules, sides: Readonly<Record<string, string>> = {}): ViewAtlasStore {
  const store = createViewAtlasStore(createInMemoryApp().app, `players-fight-${names.join('')}`);
  const tokens: Record<string, TokenEntity> = {};
  for (const written of names) {
    const name = written.replace('?', '');
    tokens[name] = { id: name, kind: 'token', x: 0, y: 0, imagePath: `${name}.png`, ...(written.endsWith('?') && { isHidden: true }), ...(sides[name] && { side: sides[name] }) } as TokenEntity;
    store.getState().addToInitiative({ tokenId: name, name, initiative: 0, initiativeModifier: 0, imagePath: '', isNPC: true });
  }
  store.setState((state) => ({ persistenceEnabled: false, mapLoaded: true, objects: { ...state.objects, tokens } }));
  store.getState().startCombat(rules);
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
    // The fight begins with a hidden turn: the first one players will see has begun for them
    expect([shown(first), next(first), next(first), next(first), next(first)]).toEqual(['1 a [a b]', '1 a [a b]', '1 b [a b]', '1 b [a b]', '2 a [a b]']);
  });

  it('is the fight itself while they see who acts, and leaves nothing in the scene\'s file then', () => {
    const store = fight(['a', 'ghost?', 'b']);
    const state = store.getState();
    expect(fightForPlayers(state, null)).toBe(state.initiative);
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

  it('goes on to the next turn they will see once its holder is gone, delays or is hidden too', () => {
    const leaving = fight(['a', 'ghost?', 'b']);
    next(leaving);
    leaving.getState().removeFromInitiative(id(leaving, 'a'));
    expect(shown(leaving)).toBe('1 b [b]');

    const delaying = fight(['a', 'ghost?', 'b']);
    delaying.getState().delayInitiativeTurn(id(delaying, 'a'));
    expect(shown(delaying)).toBe('1 b [a b]');

    const hiding = fight(['a', 'b', 'c']);
    next(hiding);
    hiding.getState().updateToken('b', { isHidden: true });
    expect(shown(hiding)).toBe('1 c [a c]');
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
    // Opponents nobody is seen of still have their side's turn: the GM may track only the players
    const alone = fight(['hero', 'spy?'], { mode: 'sides', roll: '1d20', firstSide: 'players' }, { hero: 'players' });
    expect(next(alone)).toBe('1 opponents [hero]');
  });
});
