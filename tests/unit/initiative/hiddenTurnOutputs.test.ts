// @vitest-environment jsdom
import { Container, Ticker } from 'pixi.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PlayerCameraState } from '../../../src/app/local-player-view';
import { movedThisTurn } from '../../../src/app/initiative/movedThisTurn';
import { TurnFlashes } from '../../../src/app/pixi/token-renderer/turnMarker/TurnFlashes';
import type { TokenGroupContainer } from '../../../src/app/pixi/token-renderer/types';
import { PlayerWindowService } from '../../../src/app/services/PlayerWindowService';
import { watchFights, type FightStore } from '../../../src/app/soundDirector/fightWatch';
import { createViewAtlasStore, type ViewAtlasStore } from '../../../src/app/storeFactory';
import type { TokenEntity } from '../../../src/app/types';
import { openPlayerWindowRig, type PlayerWindowRig, type RigView } from '../../helpers/playerWindowRig';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

afterEach(() => { PlayerWindowService.getInstance()?.destroy(); vi.restoreAllMocks(); });

const PLACES: Readonly<Record<string, number>> = { hero: 0, goblin: 600, ghost: 5000 };

/** A scene whose combatants take their turns in the order given, those with a `?` hidden from the players; the fight has not begun. */
function scene(...names: string[]): ViewAtlasStore {
  const store = createViewAtlasStore(createInMemoryApp().app, `hidden-turn-${names.join('')}`);
  const tokens = Object.fromEntries(names.map((written): [string, TokenEntity] => {
    const id = written.replace('?', '');
    return [id, { id, kind: 'token', x: PLACES[id] ?? 0, y: 0, imagePath: '', ...(written.endsWith('?') && { isHidden: true }) }];
  }));
  store.setState((state) => ({ persistenceEnabled: false, mapLoaded: true, mapPath: 'cave.atlasmap', objects: { ...state.objects, tokens } }));
  for (const id of Object.keys(tokens)) store.getState().addToInitiative({ tokenId: id, name: id, initiative: 0, initiativeModifier: 0, imagePath: '', isNPC: true });
  return store;
}
const next = (store: ViewAtlasStore): void => store.getState().nextTurn();

describe('the player window\'s camera through a hidden turn', () => {
  /** The window shows `store`'s scene as the GM's view does, at the hero. */
  function shownIn(store: ViewAtlasStore): { rig: PlayerWindowRig; view: RigView; seenAt: () => number } {
    const rig = openPlayerWindowRig();
    const view: RigView = { ...rig.createView(at(0)), store };
    rig.service.presentCanvas(view, 'scene-a');
    rig.frame(0);
    return { rig, view, seenAt: () => view.rendered.at(-1)!.centerX };
  }
  const at = (centerX: number): PlayerCameraState => ({ centerX, centerY: 0, scale: 1 });

  it('stays where it is while the GM\'s goes to the hidden one, then goes straight to the next turn they see', () => {
    const store = scene('hero', 'ghost?', 'goblin');
    store.getState().startCombat();
    const { rig, view, seenAt } = shownIn(store);
    next(store);
    view.look(at(5000));
    rig.frame(100);
    view.look(at(4800));
    rig.frame(200);
    expect(seenAt()).toBe(0);

    next(store);
    const way: number[] = [];
    for (let ms = 50; ms <= 1000; ms += 50) {
      // The GM's view on its own way back from there
      view.look(at(ms < 950 ? 4800 - (4200 * ms) / 950 : 600));
      rig.frame(200 + ms);
      way.push(seenAt());
    }
    expect(way.every((x, step) => x >= (way[step - 1] ?? 0) && x <= 600), way.join()).toBe(true);
    expect(way.some((x) => x > 0 && x < 600)).toBe(true);
    expect(seenAt()).toBe(600);
    // From here on it goes along with the GM again
    view.look(at(700));
    rig.frame(1300);
    expect(seenAt()).toBe(700);
  });

  it('comes back to the GM\'s view as the fight ends, and stays for a hidden first turn too', () => {
    const store = scene('ghost?', 'hero');
    const { rig, view, seenAt } = shownIn(store);
    store.getState().startCombat();
    view.look(at(5000));
    rig.frame(100);
    expect(seenAt()).toBe(0);
    store.getState().endCombat();
    for (let time = 200; time <= 1300; time += 100) rig.frame(time);
    expect(seenAt()).toBe(5000);
  });

  it('lets go of a pin where players stood, not where the hidden one is', () => {
    const store = scene('hero', 'ghost?');
    store.getState().startCombat();
    const { rig, view, seenAt } = shownIn(store);
    rig.service.freezeCamera();
    next(store);
    view.look(at(5000));
    rig.service.unfreezeCamera();
    for (let time = 100; time <= 1500; time += 100) rig.frame(time);
    expect(seenAt()).toBe(0);
  });
});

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
