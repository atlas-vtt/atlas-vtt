// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PlayerTokenMoves } from '../../../src/app/playerMoves/PlayerTokenMoves';
import { heldOnWindow } from '../../../src/app/playerMoves/heldOnWindow';
import { playerMoveScene } from '../../../src/app/playerMoves/moveScene';
import type { MapView } from '../../../src/app/online/gm/mapView';
import { SettingsService } from '../../../src/app/services/SettingsService';
import { runUntracked } from '../../../src/app/stores/history';
import { tableControlsStore } from '../../../src/app/stores/tableControlsStore';
import type { TokenEntity } from '../../../src/app/types';
import type { PlayerFrame } from '../../../src/app/types/playerFrame';
import type { WallSegment } from '../../../src/app/types/wallTypes';
import type { InitiativeState } from '../../../src/app/types/initiativeTypes';
import { createInMemoryApp } from '../../mocks/inMemoryVault';
import { installPointerEvents, type PointerInit } from '../../helpers/pointerEvents';
import { STORE_FACTORY, table as realTable, type StoreFactory, type Table } from '../online/gm/realStore';

const { createViewAtlasStore } = (await import(/* @vite-ignore */ STORE_FACTORY)) as { createViewAtlasStore: StoreFactory };

/** The window shows the map's corner at its own size, so a point of the window is that point of the map. */
const FRAME: PlayerFrame = { width: 1024, height: 768, resolution: 1, antialias: false, centerX: 512, centerY: 384, scale: 1 };

interface Rig {
  readonly table: Table;
  readonly settings: SettingsService;
  readonly moves: PlayerTokenMoves;
  readonly layer: HTMLElement;
  /** The tokens the players' picture does not show, though they are the party's. */
  readonly unseen: Set<string>;
  frame: PlayerFrame | null;
  point(type: string, x: number, y: number, init?: PointerInit): void;
  place(id: string): number[];
  edit(recipe: (draft: { objects: { tokens: Record<string, TokenEntity>; walls?: Record<string, WallSegment> }; initiative?: Partial<InitiativeState>; lighting: { enabled: boolean } }) => void): void;
}

let rigs: PlayerTokenMoves[] = [];

/** The ogre (105, 105) and the bear (315, 105) are the party's, the wolf (525, 105) is the GM's. */
function rig(allowed = true): Rig {
  const table = realTable(createViewAtlasStore);
  const { app } = createInMemoryApp();
  const settings = new SettingsService(app);
  if (allowed) settings.set('localPlayerView', { playersMoveTokens: true });
  const unseen = new Set<string>();
  const view = {
    atlasStore: table.store,
    renderer: {
      getGridOptions: () => ({ size: 70 }),
      getMapRect: () => ({ x: 0, y: 0, width: 2000, height: 1500 }),
      getTokenRenderer: () => null,
      getMeasureRenderer: () => null,
      playerRollTokens: (_map: string, ids: readonly string[]) => new Map(ids.filter((id) => !unseen.has(id)).map((id) => [id, {}])),
    },
  } as unknown as MapView;
  const surface = document.body.createDiv();
  surface.createEl('canvas').id = 'atlas-player-canvas';
  const layer = surface.createDiv();
  const scene = playerMoveScene(view);
  const made: Rig = {
    table, settings, layer, unseen, frame: FRAME,
    moves: new PlayerTokenMoves(settings, { scene: () => scene, frame: () => made.frame, rotation: () => 0 }),
    point: (type, x, y, init = {}) => {
      layer.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0, pointerType: 'touch', ...init } as PointerEventInit));
    },
    place: (id) => {
      const token = table.store.getState().objects.tokens[id];
      return [token?.x ?? Number.NaN, token?.y ?? Number.NaN];
    },
    edit: (recipe) => runUntracked(table.store, () => table.store.setState((draft) => recipe(draft as never))),
  };
  made.edit((draft) => {
    (draft as unknown as { mapPath: string }).mapPath = 'Scenes/Cave.atlasmap';
    for (const id of ['ogre', 'bear']) draft.objects.tokens[id]!.side = 'players';
  });
  made.moves.mount(layer);
  made.moves.present();
  rigs.push(made.moves);
  return made;
}

/** A finger takes what lies at `from` and carries it to `to`, without letting go. */
function carry(r: Rig, from: [number, number], to: [number, number], init: PointerInit = {}): void {
  r.point('pointerdown', ...from, init);
  r.point('pointermove', (from[0] + to[0]) / 2, (from[1] + to[1]) / 2, init);
  r.point('pointermove', ...to, init);
}
const drag = (r: Rig, from: [number, number], to: [number, number], init: PointerInit = {}): void => {
  carry(r, from, to, init);
  r.point('pointerup', ...to, init);
};
const steps = (r: Rig): number => r.table.history.getState().pastStates.length;
const note = (r: Rig): string | undefined => r.layer.querySelector('.atlas-player-move-note')?.textContent ?? undefined;

describe('moving the party\'s tokens on the player window', () => {
  beforeEach(() => {
    installPointerEvents();
    tableControlsStore.setState({ paused: false });
  });
  afterEach(() => {
    rigs.forEach((moves) => moves.destroy());
    rigs = [];
    document.body.empty();
    tableControlsStore.setState({ paused: false });
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('is off until the GM allows it, and off again at once when they take it back', () => {
    const r = rig(false);
    drag(r, [105, 105], [400, 300]);
    expect(r.place('ogre')).toEqual([105, 105]);
    expect(document.body.classList.contains('atlas-player-window--moves')).toBe(false);
    r.settings.set('localPlayerView', { playersMoveTokens: true });
    expect(document.body.classList.contains('atlas-player-window--moves')).toBe(true);
    drag(r, [105, 105], [385, 315]);
    expect(r.place('ogre')).toEqual([385, 315]);
    carry(r, [385, 315], [455, 315]);
    r.settings.set('localPlayerView', { playersMoveTokens: false });
    r.point('pointermove', 700, 700);
    expect(r.place('ogre')).toEqual([455, 315]);
    expect(r.table.store.getState().heldTokens).toEqual({});
  });

  it('moves a token live under the finger that took it, wherever on it that was, as one step the GM can undo', () => {
    const r = rig();
    carry(r, [115, 95], [410, 290]);
    expect(r.place('ogre')).toEqual([400, 300]);
    expect(heldOnWindow(r.table.store, 'ogre')).toBe(true);
    r.point('pointerup', 410, 290);
    expect(heldOnWindow(r.table.store, 'ogre')).toBe(false);
    expect(steps(r)).toBe(1);
    r.table.history.getState().undo();
    expect(r.place('ogre')).toEqual([105, 105]);
  });

  it('moves a token with each finger at the same time, and with the mouse', () => {
    const r = rig();
    carry(r, [105, 105], [200, 300], { pointerId: 1 });
    carry(r, [315, 105], [600, 400], { pointerId: 2 });
    r.point('pointermove', 220, 320, { pointerId: 1 });
    expect([r.place('ogre'), r.place('bear')]).toEqual([[220, 320], [600, 400]]);
    r.point('pointerup', 220, 320, { pointerId: 1 });
    r.point('pointerup', 600, 400, { pointerId: 2 });
    // Put down on the cells they lie on
    expect([r.place('ogre'), r.place('bear')]).toEqual([[245, 315], [595, 385]]);
    drag(r, [245, 315], [245, 455], { pointerId: 3, pointerType: 'mouse' });
    expect([r.place('ogre'), r.place('bear')]).toEqual([[245, 455], [595, 385]]);
  });

  it('leaves a token where it is for a tap, a second finger on it and the right button', () => {
    const r = rig();
    drag(r, [105, 105], [108, 107]);
    carry(r, [105, 105], [300, 300], { pointerId: 1 });
    drag(r, [300, 300], [500, 500], { pointerId: 2 });
    expect(r.place('ogre')).toEqual([300, 300]);
    r.point('pointercancel', 300, 300, { pointerId: 1 });
    drag(r, [105, 105], [500, 500], { pointerType: 'mouse', button: 2 });
    expect(r.place('ogre')).toEqual([105, 105]);
    expect(steps(r)).toBe(0);
  });

  it('gives no sign of a token that is the GM\'s, hidden, or not in the players\' picture', () => {
    const r = rig();
    r.edit((draft) => { draft.objects.tokens.bear!.isHidden = true; });
    r.unseen.add('ogre');
    for (const x of [105, 315, 525]) {
      r.point('pointermove', x, 105, { pointerType: 'mouse' });
      expect(document.body.className).not.toContain('over-token');
      drag(r, [x, 105], [x, 400]);
    }
    expect([r.place('ogre'), r.place('bear'), r.place('wolf')]).toEqual([[105, 105], [315, 105], [525, 105]]);
    expect(note(r)).toBeUndefined();
    expect(steps(r)).toBe(0);
  });

  it('takes the party\'s token from under one of the GM\'s that lies on it', () => {
    const r = rig();
    r.edit((draft) => { Object.assign(draft.objects.tokens.wolf!, { x: 105, y: 105 }); });
    drag(r, [105, 105], [385, 315]);
    expect([r.place('ogre'), r.place('wolf')]).toEqual([[385, 315], [105, 105]]);
  });

  it('stops a token at a wall of a lit scene', () => {
    const r = rig();
    r.edit((draft) => {
      draft.lighting.enabled = true;
      draft.objects.walls = { w: { id: 'w', kind: 'wall', type: 'solid', p1: { x: 210, y: 0 }, p2: { x: 210, y: 1500 } } as WallSegment };
    });
    drag(r, [105, 105], [600, 105]);
    expect(r.place('ogre')[0]).toBeLessThan(210);
    expect(r.place('ogre')[0]).toBeGreaterThan(105);
  });

  it('holds tokens still and says why while play is paused, or for a token that fights out of its turn', () => {
    const r = rig();
    tableControlsStore.setState({ paused: true });
    drag(r, [105, 105], [385, 315]);
    expect(note(r)).toBe('Play is paused');
    tableControlsStore.setState({ paused: false });
    r.edit((draft) => {
      draft.initiative = { isActive: true, round: 1, entries: [{ id: 'e1', tokenId: 'bear', isActive: true }, { id: 'e2', tokenId: 'ogre', isActive: false }] } as never;
    });
    drag(r, [105, 105], [385, 315]);
    expect(r.place('ogre')).toEqual([385, 315]);
    r.settings.set('initiativeTurnOptions', { movesOnTurn: true });
    drag(r, [385, 315], [595, 315]);
    expect(note(r)).toBe('It is not this token\'s turn');
    expect(r.place('ogre')).toEqual([385, 315]);
    drag(r, [315, 105], [315, 385]);
    expect(r.place('bear')).toEqual([315, 385]);
  });

  it('lets the GM take a token over, and finds none while players see no live picture', () => {
    const r = rig();
    carry(r, [105, 105], [300, 300]);
    r.table.store.getState().setHeldTokens({ ogre: { x: 300, y: 300 } });
    r.point('pointermove', 700, 700);
    r.point('pointerup', 700, 700);
    expect(r.place('ogre')).toEqual([300, 300]);
    r.table.store.getState().setHeldTokens({});
    r.frame = null;
    drag(r, [315, 105], [600, 600]);
    expect(r.place('bear')).toEqual([315, 105]);
  });

  it('puts carried tokens down where they are when the GM goes to another scene', () => {
    const r = rig();
    carry(r, [105, 105], [300, 300]);
    r.moves.hold();
    expect(r.table.store.getState().heldTokens).toEqual({});
    r.point('pointermove', 700, 700);
    expect(r.place('ogre')).toEqual([315, 315]);
    expect(steps(r)).toBe(1);
  });

  it('leaves presses on what stands over the map to it', () => {
    const r = rig();
    const list = r.layer.createDiv();
    list.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 105, clientY: 105, button: 0 }));
    r.point('pointermove', 400, 300, { pointerId: 1 });
    expect(r.place('ogre')).toEqual([105, 105]);
  });
});
