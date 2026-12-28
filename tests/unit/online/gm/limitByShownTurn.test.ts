import { describe, expect, it } from 'vitest';
import { sharedTokenMove, type TokenMoves } from '../../../../src/app/online/gm/moveShare.ts';
import { createViewAtlasStore, type ViewAtlasStore } from '../../../../src/app/storeFactory';
import type { TokenEntity } from '../../../../src/app/types';
import { createInMemoryApp } from '../../../mocks/inMemoryVault';

const MOVES: TokenMoves = { rules: () => ({ steps: [], countPerTurn: false }), speedOf: () => 30, prepare: () => undefined };

/** A fight between `names` in that order, on Atlas's own store; those named with a `?` are hidden from the players. */
function fight(names: readonly string[]): ViewAtlasStore {
  const store = createViewAtlasStore(createInMemoryApp().app, `limit-by-turn-${names.join('')}`);
  const tokens: Record<string, TokenEntity> = {};
  for (const written of names) {
    const name = written.replace('?', '');
    tokens[name] = { id: name, kind: 'token', x: 0, y: 0, imagePath: `${name}.png`, ...(written.endsWith('?') && { isHidden: true }) } as TokenEntity;
    store.getState().addToInitiative({ tokenId: name, name, initiative: 0, initiativeModifier: 0, imagePath: '', isNPC: true });
  }
  store.setState((state) => ({ persistenceEnabled: false, mapLoaded: true, objects: { ...state.objects, tokens } }));
  store.getState().startCombat();
  return store;
}
/** What players are told the hero may still move. */
const told = (store: ViewAtlasStore): unknown => sharedTokenMove(store.getState(), MOVES, store.getState().objects.tokens.hero!, true);

describe('the limit on movement, by the turn players are shown', () => {
  it('starts anew with the next turn they see, not with a hidden one before it', () => {
    const store = fight(['hero', 'ghost?', 'ally']);
    store.getState().countTurnMove(['hero'], 20);
    expect(told(store)).toEqual({ speed: 30, moved: 20, left: 10 });
    store.getState().nextTurn();
    expect(told(store)).toEqual({ speed: 30, moved: 20, left: 10 });
    store.getState().nextTurn();
    expect(told(store)).toEqual({ speed: 30, left: 30 });
  });

  it('is not told of while a fight that began with a hidden turn has not begun for them', () => {
    const store = fight(['ghost?', 'hero']);
    expect(told(store)).toBeNull();
    store.getState().nextTurn();
    expect(told(store)).toEqual({ speed: 30, left: 30 });
  });
});
