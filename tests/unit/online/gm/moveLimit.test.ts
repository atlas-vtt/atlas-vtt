import type { PlayerDrag, PlayerMove } from '../../../../src/app/online/protocol/index.ts';
import { describe, expect, it } from 'vitest';
import { movedThisTurn } from '../../../../src/app/initiative/movedThisTurn';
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

describe('what is left of a turn\'s movement', () => {
  const STEPS: MovementRules = { steps: [{ name: 'Move', multiple: 1, color: '#22c55e' }, { name: 'Dash', multiple: 2, color: '#f59e0b' }], countPerTurn: false };
  const moves = (rules: MovementRules, speed: number | null = 30): TokenMoves => ({ rules: () => rules, speedOf: () => speed, prepare: () => undefined });
  const state = { initiative: FIGHT, objects: { tokens: {} }, turnMoves: undefined };
  const ogreToken = token('ogre', { x: 0, y: 0 });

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
