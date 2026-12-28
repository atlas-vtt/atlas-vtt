// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AtlasView } from '../../../src/app/atlas-view';
import type { PlayerCameraState } from '../../../src/app/local-player-view';
import { TurnAnnouncer } from '../../../src/app/react/components/TurnAnnouncer';
import { AtlasUIContext } from '../../../src/app/react/root/AtlasUIContext';
import { ViewStoreProvider } from '../../../src/app/react/ViewStoreContext';
import { PlayerWindowService } from '../../../src/app/services/PlayerWindowService';
import { createViewAtlasStore, type ViewAtlasStore } from '../../../src/app/storeFactory';
import type { TokenEntity } from '../../../src/app/types';
import type { InitiativeRules } from '../../../src/app/types/initiativeRulesTypes';
import { playerWindowStore } from '../../../src/app/stores/playerWindowStore';
import { openPlayerWindowRig, type PlayerWindowRig } from '../../helpers/playerWindowRig';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

/** Closes the table there is, its player window too, whose clock would run on. */
const leave = (): void => {
  cleanup();
  PlayerWindowService.getInstance()?.destroy();
};

afterEach(() => {
  leave();
  vi.restoreAllMocks();
});

const PLACES: Readonly<Record<string, number>> = { hero: 0, goblin: 600, ghost: 5000, spy: 5000 };
const at = (centerX: number): PlayerCameraState => ({ centerX, centerY: 0, scale: 1 });

interface Named { readonly rules?: InitiativeRules; readonly sides?: Readonly<Record<string, string>> }

/** Atlas's own store of a scene whose combatants act in the order given, those with a `?` hidden from the players. */
function scene(names: readonly string[], { rules, sides = {} }: Named = {}): ViewAtlasStore {
  const { app } = createInMemoryApp();
  const store = createViewAtlasStore(app, `follow-${names.join('')}`);
  const tokens = Object.fromEntries(names.map((written): [string, TokenEntity] => {
    const id = written.replace('?', '');
    return [id, { id, kind: 'token', x: PLACES[id] ?? 0, y: 0, size: 1, imagePath: '', ...(written.endsWith('?') && { isHidden: true }), ...(sides[id] && { side: sides[id] }) } as TokenEntity];
  }));
  store.setState((state) => ({ persistenceEnabled: false, mapLoaded: true, isGMView: true, mapPath: 'cave.atlasmap', objects: { ...state.objects, tokens } }));
  for (const id of Object.keys(tokens)) store.getState().addToInitiative({ tokenId: id, name: id, initiative: 0, initiativeModifier: 0, imagePath: '', isNPC: true });
  store.getState().startCombat(rules);
  return store;
}

interface Table {
  readonly rig: PlayerWindowRig;
  /** Where the GM's view looks, and where the player window's last frame did. */
  gm(): number;
  players(): number;
  next(): void;
  /** The GM's own hand on the map. */
  look(x: number): void;
  /** Presents the scene, which stands on `scene-b`, in place of the one players see. */
  present(): void;
  /** Another scene tab of the GM's view, or the presented one again. */
  tab(id: string): void;
}

/** The GM's view of `store` with its turn announcer, shown in an open player window; the view goes at once where Atlas pans it. */
function table(store: ViewAtlasStore, presented = true): Table {
  const rig = openPlayerWindowRig();
  const view = { ...rig.createView(at(0)), store };
  let activeTabId = presented ? 'scene-a' : 'scene-b';
  let time = 0;
  if (presented) rig.service.presentCanvas(view, 'scene-a');
  const centre = (): PlayerCameraState => view.getCamera!()!;
  const viewport = {
    screenWidth: 800, screenHeight: 600, scale: { x: 1 }, options: {},
    get center() { return { x: centre().centerX, y: centre().centerY }; },
    plugins: { get: () => null, add: (_name: string, pan: { options: { position: { x: number } } }) => view.look(at(pan.options.position.x)) },
  };
  const atlas = { renderer: { getViewportInstance: () => viewport, canvasShowsToken: () => true }, tabMetaStore: { getState: () => ({ activeTabId }) } } as unknown as AtlasView;
  const { app } = createInMemoryApp();
  render(
    <AtlasUIContext.Provider value={{ app, view: atlas, pixiApp: null, renderer: null }}>
      <ViewStoreProvider store={store}><TurnAnnouncer /></ViewStoreProvider>
    </AtlasUIContext.Provider>,
  );
  return {
    rig,
    gm: () => centre().centerX,
    players: () => {
      rig.frame(time += 2000);
      return view.rendered.at(-1)!.centerX;
    },
    next: () => act(() => store.getState().nextTurn()),
    look: (x) => view.look(at(x)),
    present: () => rig.service.presentCanvas(view, 'scene-b'),
    tab: (id) => {
      activeTabId = id;
      if (id === 'scene-a') rig.service.releaseHeldFrame(view);
      else rig.service.holdCurrentFrame();
    },
  };
}

const AMBUSH: InitiativeRules = { mode: 'sides', roll: '1d20', firstSide: 'players', sides: [{ id: 'players' }, { id: 'side-abc123', name: 'Ambushers' }, { id: 'opponents' }] };

describe('the turn followed while players look along with the GM\'s view', () => {
  it('never shows them where a hidden creature stands: the view stays, and goes on to the next turn they see', () => {
    const { next, players, gm } = table(scene(['hero', 'ghost?', 'goblin']));
    next();
    expect([gm(), players()]).toEqual([0, 0]);
    next();
    expect([gm(), players()]).toEqual([600, 600]);
  });

  it('by sides goes to the first they see of the side that acts, else nowhere', () => {
    const onlyHidden = table(scene(['hero', 'spy?'], { rules: { mode: 'sides', roll: '1d20', firstSide: 'players' }, sides: { hero: 'players' } }));
    onlyHidden.next();
    expect(onlyHidden.players()).toBe(0);
    leave();

    const hiddenFirst = table(scene(['hero', 'spy?', 'goblin'], { rules: { mode: 'sides', roll: '1d20', firstSide: 'players' }, sides: { hero: 'players' } }));
    hiddenFirst.next();
    expect(hiddenFirst.players()).toBe(600);
  });

  it('by sides goes past a hidden side that acts at the same time as one they see', () => {
    const store = scene(['hero', 'spy?', 'goblin'], { rules: AMBUSH, sides: { hero: 'players', spy: 'side-abc123', goblin: 'opponents' } });
    const { players } = table(store);
    act(() => { void store.setState((draft) => { Object.assign(draft.initiative.sides!, { roll: '1d6', active: 'side-abc123', rolls: { 1: { players: 1, 'side-abc123': 5, opponents: 5 } } }); }); });
    expect(players()).toBe(600);
  });

  it('holds from the moment a scene is presented whose fight is at a hidden turn already', () => {
    const { next, look, present, players } = table(scene(['hero', 'ghost?', 'spy?', 'goblin']), false);
    next();
    look(300);
    present();
    expect(players()).toBe(300);
    next();
    expect(players()).toBe(300);
    next();
    expect(players()).toBe(600);
  });

  it('holds while their frame is held on another floor of the scene, so the way back shows nothing', () => {
    const { rig, next, look, players, tab, gm } = table(scene(['hero', 'ghost?', 'goblin']));
    expect(players()).toBe(0);
    rig.service.holdCurrentFrame();
    look(900);
    next();
    expect(gm()).toBe(900);
    look(0);
    tab('scene-a');
    expect(players()).toBe(0);
  });

  it('holds through a pause, whose end shows them the GM\'s view', () => {
    const { rig, next, players } = table(scene(['hero', 'ghost?']));
    rig.service.freezeCamera();
    playerWindowStore.setState({ frozenByPause: true });
    next();
    rig.service.unfreezeCamera();
    expect(players()).toBe(0);
  });
});

describe('the turn followed where players do not see the GM\'s view', () => {
  it('goes to a hidden creature with their view pinned, which stays', () => {
    const { rig, next, players, gm } = table(scene(['hero', 'ghost?']));
    rig.service.freezeCamera();
    next();
    expect([gm(), players()]).toEqual([5000, 0]);
  });

  it('goes to a hidden creature with the window closed, and on another scene\'s tab', () => {
    const closed = table(scene(['hero', 'ghost?']));
    closed.rig.closeWindow();
    closed.next();
    expect(closed.gm()).toBe(5000);
    leave();

    const elsewhere = table(scene(['hero', 'ghost?']));
    elsewhere.tab('scene-b');
    elsewhere.next();
    expect(elsewhere.gm()).toBe(5000);
  });
});
