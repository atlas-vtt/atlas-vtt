// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { PlayerTokenMoves } from '../../../src/app/playerMoves/PlayerTokenMoves';
import { heldOnWindow } from '../../../src/app/playerMoves/heldOnWindow';
import { playerMoveScene } from '../../../src/app/playerMoves/moveScene';
import type { MapView } from '../../../src/app/online/gm/mapView';
import { SettingsService } from '../../../src/app/services/SettingsService';
import { runUntracked } from '../../../src/app/stores/history';
import { tableControlsStore } from '../../../src/app/stores/tableControlsStore';
import type { TvRotation } from '../../../src/app/services/tableTvSettings';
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
  /** What hears the presses, which holds a pressed pointer's capture. */
  readonly surface: HTMLElement;
  readonly rotation: Mock<() => TvRotation>;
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
      getTokenRenderer: () => ({ tokenMovement: () => ({ rules: () => ({ steps: [], countPerTurn: false }), speedOf: (token: TokenEntity) => token.speed ?? null, prepare: () => undefined }), collectionRules: () => ({ resources: () => [] }) }),
      getMeasureRenderer: () => null,
      playerRollTokens: (_map: string, ids: readonly string[]) => new Map(ids.filter((id) => !unseen.has(id)).map((id) => [id, {}])),
    },
  } as unknown as MapView;
  const surface = document.body.createDiv();
  surface.createEl('canvas').id = 'atlas-player-canvas';
  const layer = surface.createDiv();
  const scene = playerMoveScene(view);
  const made: Rig = {
    table, settings, layer, surface, unseen, frame: FRAME, rotation: vi.fn(() => 0 as const),
    moves: new PlayerTokenMoves(settings, { scene: () => scene, frame: () => made.frame, rotation: () => made.rotation() }),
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

  it('brings those that follow a token along behind it, each drawn under the finger\'s way, and lets another finger take one from where it stood', () => {
    const r = rig();
    r.edit((draft) => { Object.assign(draft.objects.tokens.bear!, { x: 35, y: 105, follows: 'ogre' }); });
    carry(r, [105, 105], [525, 105], { pointerId: 1 });
    expect([r.place('ogre'), r.place('bear')]).toEqual([[525, 105], [455, 105]]);
    expect(heldOnWindow(r.table.store, 'bear')).toBe(true);
    carry(r, [455, 105], [455, 455], { pointerId: 2 });
    expect(r.place('bear')).toEqual([455, 455]);
    r.point('pointermove', 595, 105, { pointerId: 1 });
    expect(r.place('bear')).toEqual([455, 455]);
    r.point('pointercancel', 455, 455, { pointerId: 2 });
    expect(r.place('bear')).toEqual([35, 105]);
    r.point('pointerup', 595, 105, { pointerId: 1 });
    expect([r.place('ogre'), r.place('bear')]).toEqual([[595, 105], [525, 105]]);
    expect(steps(r)).toBe(1);
  });

  it('ends a token\'s way where its movement of the turn does, where the GM limits that, and says so', () => {
    const r = rig();
    r.edit((draft) => {
      draft.initiative = { isActive: true, round: 1, entries: [{ id: 'e', tokenId: 'ogre', isActive: true }] } as never;
      Object.assign(draft.objects.tokens.ogre!, { speed: 10 });
    });
    r.settings.set('localPlayerView', { playersMoveTokens: true, limitMoves: true });
    drag(r, [105, 105], [525, 105]);
    expect(r.place('ogre')).toEqual([245, 105]);
    expect(note(r)).toBe('This token has no movement left this turn');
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

  it('puts a token down where it is once its pointer is lost without a release, and leaves the next edit a step of its own', () => {
    const r = rig();
    carry(r, [105, 105], [300, 300]);
    // A touch leaves the picture for the surface as the drag begins
    r.point('lostpointercapture', 300, 300);
    expect(heldOnWindow(r.table.store, 'ogre')).toBe(true);
    r.surface.dispatchEvent(new PointerEvent('lostpointercapture', { bubbles: true, pointerId: 1 }));
    expect([r.place('ogre'), r.table.store.getState().heldTokens, steps(r)]).toEqual([[315, 315], {}, 1]);
    r.table.store.setState((draft) => { draft.objects.tokens.wolf!.x = 700; });
    expect(steps(r)).toBe(2);
    drag(r, [315, 315], [455, 315]);
    expect(r.place('ogre')).toEqual([455, 315]);
  });

  it('ends the mouse\'s drag when the window loses the focus, and leaves a finger\'s alone', () => {
    const r = rig();
    carry(r, [105, 105], [300, 300], { pointerId: 1, pointerType: 'mouse' });
    carry(r, [315, 105], [600, 400], { pointerId: 2 });
    window.dispatchEvent(new Event('blur'));
    expect(document.body.className).not.toContain('drags-token');
    expect([heldOnWindow(r.table.store, 'ogre'), heldOnWindow(r.table.store, 'bear')]).toEqual([false, true]);
    r.point('pointermove', 700, 700, { pointerId: 1, pointerType: 'mouse' });
    r.point('pointermove', 620, 420, { pointerId: 2 });
    expect([r.place('ogre'), r.place('bear')]).toEqual([[315, 315], [620, 420]]);
  });

  it('never pulls a token back that someone else moved while a finger was on it', () => {
    const r = rig();
    const elsewhere = (held: Record<string, { x: number; y: number }>): void => r.table.store.getState().setHeldTokens(held);
    const online = (x: number): void => r.edit((draft) => { draft.objects.tokens.ogre!.x = x; });
    // Pressed while an online player drags it
    elsewhere({ ogre: { x: 105, y: 105 } });
    carry(r, [105, 105], [300, 300]);
    expect(heldOnWindow(r.table.store, 'ogre')).toBe(false);
    online(245);
    elsewhere({});
    r.point('pointermove', 310, 310);
    r.point('pointerup', 310, 310);
    expect(r.place('ogre')).toEqual([245, 105]);
    // Taken from under a finger that rests on it
    r.point('pointerdown', 245, 105);
    elsewhere({ ogre: { x: 245, y: 105 } });
    online(455);
    elsewhere({});
    r.point('pointermove', 245, 400);
    r.point('pointerup', 245, 400);
    expect(r.place('ogre')).toEqual([455, 105]);
    // Taken out of the finger's drag, by the GM dragging this token or another
    for (const taken of ['ogre', 'wolf']) {
      const [x, y] = r.place('ogre') as [number, number];
      carry(r, [x, y], [x, y + 140]);
      elsewhere({ [taken]: { x: 0, y: 0 } });
      expect(heldOnWindow(r.table.store, 'ogre')).toBe(false);
      elsewhere({});
      r.point('pointermove', 900, 900);
      r.point('pointerup', 900, 900);
      expect(r.place('ogre')).toEqual([x, y + 140]);
    }
    // The next press takes it again
    drag(r, [455, 385], [455, 455]);
    expect(r.place('ogre')).toEqual([455, 455]);
  });

  it('puts a carried token back and says why once play is paused, and play going on does not give it to the finger again', () => {
    const r = rig();
    carry(r, [105, 105], [300, 300]);
    tableControlsStore.setState({ paused: true });
    r.point('pointermove', 320, 320);
    expect([r.place('ogre'), note(r)]).toEqual([[105, 105], 'Play is paused']);
    tableControlsStore.setState({ paused: false });
    r.point('pointermove', 500, 500);
    expect(r.place('ogre')).toEqual([105, 105]);
  });

  it('says why to a finger that only rested when play was paused, and gives it nothing once play goes on', () => {
    const r = rig();
    r.point('pointerdown', 105, 105);
    tableControlsStore.setState({ paused: true });
    r.point('pointermove', 600, 600);
    expect(note(r)).toBe('Play is paused');
    tableControlsStore.setState({ paused: false });
    r.point('pointermove', 605, 600);
    expect(r.place('ogre')).toEqual([105, 105]);
  });

  it('shows the mouse\'s hand only while it can take or holds a token, and reads nothing of the window while the switch is off', () => {
    const r = rig();
    const mouse = { pointerType: 'mouse' as const };
    const cursor = (): string => ['over-token', 'drags-token'].filter((name) => document.body.classList.contains(`atlas-player-window--${name}`)).join();
    r.point('pointermove', 105, 105, mouse);
    expect(cursor()).toBe('over-token');
    r.moves.letGo();
    expect(cursor()).toBe('');
    for (const end of [() => r.point('pointercancel', 0, 0, mouse), () => r.moves.present(), () => r.settings.set('localPlayerView', { playersMoveTokens: false })]) {
      const [x, y] = r.place('ogre') as [number, number];
      carry(r, [x, y], [x + 70, y], mouse);
      expect(cursor()).toBe('drags-token');
      end();
      expect(cursor()).toBe('');
    }
    r.rotation.mockClear();
    r.point('pointermove', 300, 300, mouse);
    r.point('pointerdown', 300, 300, mouse);
    expect(r.rotation).not.toHaveBeenCalled();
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
