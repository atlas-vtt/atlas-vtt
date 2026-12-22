import type { PlayerDrag, PlayerMove } from '../../../../src/app/online/protocol/index.ts';
import { describe, expect, it } from 'vitest';
import { movedThisTurn } from '../../../../src/app/initiative/movedThisTurn';
import { sceneWalls } from '../../../../src/app/online/gm/moveCheck.ts';
import { putDownWay, trailBehind, type MoveWalls } from '../../../../src/app/online/movement/index.ts';
import { sharedTokenMove, type TokenMoves } from '../../../../src/app/online/gm/moveShare.ts';
import { moveLeft } from '../../../../src/app/online/gm/playerTurnMoves.ts';
import type { MovementRules } from '../../../../src/app/measure/movementRules';
import { runUntracked } from '../../../../src/app/stores/history';
import type { InitiativeState } from '../../../../src/app/types/initiativeTypes';
import { ALIAS, ANA, SCENE, STORE_FACTORY, table as realTable, type StoreFactory, type Table } from './realStore.ts';
import { token } from './shareHarness.ts';

const { createViewAtlasStore } = (await import(/* @vite-ignore */ STORE_FACTORY)) as { createViewAtlasStore: StoreFactory };

type Point = { readonly x: number; readonly y: number };
type State = Parameters<typeof movedThisTurn>[0];
/** Five feet for each cell along x or y, whichever is more. */
const feet = (path: readonly Point[]): number => path.slice(1).reduce((sum, p, i) => sum + Math.max(Math.abs(p.x - path[i]!.x), Math.abs(p.y - path[i]!.y)), 0) / 70 * 5;
const FIGHT = { isActive: true, round: 1, entries: [{ id: 'e-ogre', tokenId: 'ogre', isActive: true }] } as unknown as InitiativeState;

/** Ana's ogre (at column 1, row 1) in its turn, which may go `speed` feet in it. */
function fight(speed: number): Table {
  let t: Table | null = null;
  const moved = (id: string): number => (t === null ? 0 : movedThisTurn(t.store.getState() as State, id));
  t = realTable(createViewAtlasStore, () => null, () => false, (_id, path) => feet(path), { moveLeft: (id) => Math.max(0, speed - moved(id)), wayCost: (_id, path) => feet(path) });
  runUntracked(t.store, () => t.store.setState((draft) => {
    (draft as { initiative?: InitiativeState }).initiative = FIGHT;
  }));
  return t;
}
const at = (column: number, row = 1): Point => ({ x: column * 70 + 35, y: row * 70 + 35 });
const move = (to: Point, via?: readonly Point[]): PlayerMove => ({ t: 'move', scene: SCENE, id: ALIAS.ogre, ...to, ...(via && { via: via.map(({ x, y }) => [x, y] as const) }) });
const drag = (to: Point, via?: readonly Point[]): PlayerDrag => ({ ...move(to, via), t: 'drag' });
const ogre = ({ store }: Table): Point => {
  const { x, y } = store.getState().objects.tokens.ogre!;
  return { x, y };
};
const refusals = ({ sent }: Table): unknown[] => sent.map(({ body }) => (body.t === 'move-refused' ? body.reason : body.t));

describe('a player\'s move where the GM limits movement', () => {
  it('ends where the turn\'s movement does, on the way to where the player sent it, and says so', () => {
    const t = fight(30);
    t.moves.receive(ANA, move(at(20)));
    expect(ogre(t)).toEqual(at(7));
    expect(refusals(t)).toEqual(['limit']);
    // What the turn has left is counted over its moves, and nothing is left now.
    t.moves.receive(ANA, move(at(8)));
    expect(ogre(t)).toEqual(at(7));
    expect(refusals(t)).toEqual(['limit', 'limit']);
    t.history.getState().undo();
    expect(ogre(t)).toEqual(at(1));
    t.moves.receive(ANA, move(at(4)));
    expect(ogre(t)).toEqual(at(4));
  });

  it('counts the way through the corners the player set', () => {
    const t = fight(30);
    t.moves.receive(ANA, move(at(1, 9), [at(5)]));
    expect(ogre(t)).toEqual(at(4, 3));
  });

  it('holds a dragged token there, whatever a page streams, and drops it where it stands', () => {
    const t = fight(30);
    for (const column of [3, 6, 12, 20]) t.moves.drag(ANA, drag(at(column)));
    expect(ogre(t).x).toBeLessThan(at(8).x);
    t.moves.receive(ANA, move(at(20)));
    expect(ogre(t)).toEqual(at(7));
    expect(movedThisTurn(t.store.getState() as State, 'ogre')).toBe(30);
  });
});

describe('a move that ends short where the GM limits movement', () => {
  /** Cells right of column 1 cost double: difficult ground. */
  const dear = (path: readonly Point[]): number => path.slice(1).reduce((sum, p, i) => sum + feet([path[i]!, p]) * (p.x > at(1).x ? 2 : 1), 0);
  const WALL = (x1: number, y1: number, x2: number, y2: number): MoveWalls => sceneWalls({ w: { id: 'w', kind: 'wall', type: 'solid', p1: { x: x1, y: y1 }, p2: { x: x2, y: y2 } } }, true, { width: 2000, height: 1500 })!;
  const made = (left: number, walls: MoveWalls | null, cost = dear): Table => realTable(createViewAtlasStore, () => walls, () => false, (_id, path) => cost(path), { moveLeft: () => left, wayCost: (_id, path) => cost(path) });

  it('names the limit only where the way asked for costs more than is left, whatever lies beside it', () => {
    // A wall above: the step up is stopped by it, and five feet would have been enough.
    const walled = made(5, WALL(0, 70, 2000, 70));
    walled.moves.receive(ANA, move(at(1, 0)));
    expect([ogre(walled), refusals(walled)]).toEqual([at(1), [undefined]]);
    // Difficult ground to the right costs ten, open ground to the left five.
    const open = made(5, null);
    open.moves.receive(ANA, move(at(2)));
    open.moves.receive(ANA, move(at(0)));
    expect([ogre(open), refusals(open)]).toEqual([at(0), ['limit']]);
  });

  it('puts no token down past its limit: neither where a wall pushes the drop onto dearer ground, nor where the limit came up under way', () => {
    // The limit comes up while the token is out at column 9: it is drawn back, or goes home where a corner it set lies beyond.
    for (const [via, home] of [[undefined, at(5)], [[at(7)], at(1)]] as const) {
      let left = 1_000;
      const t = realTable(createViewAtlasStore, () => null, () => false, (_id, path) => feet(path), { moveLeft: () => left, wayCost: (_id, path) => feet(path) });
      t.moves.drag(ANA, drag(at(9), via));
      left = 20;
      t.moves.drag(ANA, drag(at(10), via));
      t.moves.receive(ANA, move(at(10), via));
      expect([ogre(t), refusals(t)]).toEqual([home, ['limit']]);
    }
    const pushed = putDownWay({ corners: [at(1)], landing: at(1) }, at(2), { reaches: () => true, land: (_from, to) => to, snap: (point) => point, cell: 70 }, { left: 5, cost: dear });
    expect(pushed).toBeNull();
  });
});

describe('a way a page made up', () => {
  it('is worked out at once however far its corners lie, on a map of unknown size', () => {
    const calls = { cost: 0 };
    const counted = realTable(createViewAtlasStore, () => null, () => false, undefined, { map: null, moveLeft: () => 30, wayCost: (_id, path) => ((calls.cost += 1), feet(path)) });
    counted.moves.receive(ANA, move(at(3), Array.from({ length: 40 }, (_, index) => ({ x: index % 2 === 0 ? 1_000_000 : -1_000_000, y: 35 }))));
    expect(calls.cost).toBeLessThan(2_000);
    // One that follows walks a way of a million pixels no slower
    calls.cost = 0;
    const trailed = trailBehind({ x: 0, y: 0 }, [{ x: 0, y: 0 }, { x: 1_000_000, y: 0 }], 70, { reaches: () => true, snap: (point) => point, cell: 70 }, { left: 30, cost: (path) => ((calls.cost += 1), feet(path)) });
    expect(calls.cost).toBeLessThan(40);
    expect(trailed!.at.x).toBeGreaterThan(30 / 5 * 70 - 36);
    expect(trailed!.at.x).toBeLessThanOrEqual(30 / 5 * 70 + 1);
  });
});

describe('what is left of a turn\'s movement', () => {
  const STEPS: MovementRules = { steps: [{ name: 'Move', multiple: 1, color: '#22c55e' }, { name: 'Dash', multiple: 2, color: '#f59e0b' }], countPerTurn: false };
  const moves = (rules: MovementRules, speed: number | null = 30): TokenMoves => ({ rules: () => rules, speedOf: () => speed, prepare: () => undefined });
  const ogreToken = token('ogre', { x: 0, y: 0 });
  const state = { initiative: FIGHT, objects: { tokens: { ogre: ogreToken } }, turnMoves: undefined };

  it('is the last movement step\'s reach, the speed itself without steps, and is told with the token\'s speed', () => {
    expect(moveLeft(state, moves(STEPS), true, ogreToken)).toBe(60);
    expect(moveLeft(state, moves({ steps: [], countPerTurn: false }), true, ogreToken)).toBe(30);
    expect(sharedTokenMove(state, moves(STEPS), ogreToken, true)).toEqual({ speed: 30, left: 60 });
    expect(sharedTokenMove(state, moves({ steps: [], countPerTurn: false }), ogreToken, true)).toEqual({ speed: 30, left: 30 });
  });

  it('is none where nothing limits it: switched off, outside a fight, for a token beside it or without a speed', () => {
    expect(moveLeft(state, moves(STEPS), false, ogreToken)).toBeNull();
    expect(moveLeft({ ...state, initiative: { ...FIGHT, isActive: false } }, moves(STEPS), true, ogreToken)).toBeNull();
    expect(moveLeft(state, moves(STEPS), true, token('bear', { x: 0, y: 0 }))).toBeNull();
    expect(moveLeft(state, moves(STEPS, null), true, ogreToken)).toBeNull();
    expect(sharedTokenMove(state, moves(STEPS), ogreToken)).toEqual({ speed: 30 });
  });
});
