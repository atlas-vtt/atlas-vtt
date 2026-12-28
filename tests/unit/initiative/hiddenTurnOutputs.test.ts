// @vitest-environment jsdom
import { Container, Ticker } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { movedThisTurn } from '../../../src/app/initiative/movedThisTurn';
import { TurnFlashes } from '../../../src/app/pixi/token-renderer/turnMarker/TurnFlashes';
import type { TokenGroupContainer } from '../../../src/app/pixi/token-renderer/types';
import { watchFights, type FightStore } from '../../../src/app/soundDirector/fightWatch';
import { createViewAtlasStore, type ViewAtlasStore } from '../../../src/app/storeFactory';
import type { TokenEntity } from '../../../src/app/types';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

/** A scene whose combatants take their turns in the order given, those with a `?` hidden from the players; the fight has not begun. */
function scene(...names: string[]): ViewAtlasStore {
  const store = createViewAtlasStore(createInMemoryApp().app, `hidden-turn-${names.join('')}`);
  const tokens = Object.fromEntries(names.map((written): [string, TokenEntity] => {
    const id = written.replace('?', '');
    return [id, { id, kind: 'token', x: 0, y: 0, imagePath: '', ...(written.endsWith('?') && { isHidden: true }) }];
  }));
  store.setState((state) => ({ persistenceEnabled: false, mapLoaded: true, mapPath: 'cave.atlasmap', objects: { ...state.objects, tokens } }));
  for (const id of Object.keys(tokens)) store.getState().addToInitiative({ tokenId: id, name: id, initiative: 0, initiativeModifier: 0, imagePath: '', isNPC: true });
  return store;
}
const next = (store: ViewAtlasStore): void => store.getState().nextTurn();

describe('the turn\'s flash through a hidden turn', () => {
  function flashes(store: ViewAtlasStore): { players: () => number; gm: () => number; pass: (ms: number) => void } {
    const world = new Container();
    const ticker = new Ticker();
    let time = 1000;
    const turn = new TurnFlashes({
      parent: world, getState: () => store.getState(), subscribe: (listener) => store.subscribe(listener), ticker: () => ticker, reducedMotion: () => false, now: () => time,
      spriteOf: () => Object.assign(new Container(), { tokenSize: 60 }) as unknown as TokenGroupContainer,
    });
    const layers = turn.playerLayers(() => true, true);
    const [gm, players] = world.children.map((layer) => ({ layer, shown: layers.find((entry) => entry.layer === layer)?.visible }));
    expect([gm?.shown, players?.shown]).toEqual([false, true]);
    return { gm: () => gm!.layer.children.length, players: () => players!.layer.children.length, pass: (ms) => { time += ms; ticker.update(time); } };
  }

  it('neither ends the players\' flash with it, nor flashes for them when the turn comes back to the one they see still', () => {
    const store = scene('hero', 'ghost?', 'goblin');
    const flash = flashes(store);
    store.getState().startCombat();
    expect([flash.gm(), flash.players()]).toEqual([1, 1]);
    flash.pass(200);
    next(store);
    expect([flash.gm(), flash.players()]).toEqual([1, 1]);
    flash.pass(5000);
    expect([flash.gm(), flash.players()]).toEqual([0, 0]);
    store.getState().previousTurn();
    expect([flash.gm(), flash.players()]).toEqual([1, 0]);
  });

  it('comes with the start of the fight as they are shown it', () => {
    const store = scene('ghost?', 'hero');
    const flash = flashes(store);
    store.getState().startCombat();
    expect([flash.gm(), flash.players()]).toEqual([1, 0]);
    next(store);
    expect([flash.gm(), flash.players()]).toEqual([1, 1]);
  });
});

describe('what a token moved, through a hidden turn', () => {
  it('goes on counting for a token players see, and starts anew for the hidden one', () => {
    const store = scene('hero', 'ghost?', 'goblin');
    store.getState().startCombat();
    const moved = (id: string): number => movedThisTurn(store.getState(), id);
    store.getState().countTurnMove(['hero', 'ghost'], 10);
    next(store);
    expect([moved('hero'), moved('ghost')]).toEqual([10, 0]);
    store.getState().countTurnMove(['hero', 'ghost'], 5);
    expect([moved('hero'), moved('ghost')]).toEqual([15, 5]);
    next(store);
    expect([moved('hero'), moved('ghost')]).toEqual([0, 0]);
  });
});

describe('the fight\'s music', () => {
  it('starts with the first turn players see', () => {
    const store = scene('ghost?', 'hero');
    const heard: string[] = [];
    watchFights(store as unknown as FightStore, { started: () => heard.push('started'), ended: () => heard.push('ended') });
    store.getState().startCombat();
    expect(heard).toEqual([]);
    next(store);
    next(store);
    store.getState().endCombat();
    expect(heard).toEqual(['started', 'ended']);
  });
});
