import { parsePlayerMessage, type MovedToken, type PlayerDrag, type PlayerMove } from '../../../../src/app/online/protocol/index.ts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { movedThisTurn } from '../../../../src/app/initiative/movedThisTurn';
import type { MoveContext } from '../../../../src/app/online/gm/moveCheck.ts';
import { sceneWalls } from '../../../../src/app/online/gm/moveCheck.ts';
import { runUntracked } from '../../../../src/app/stores/history';
import type { TokenEntity } from '../../../../src/app/types';
import type { InitiativeState } from '../../../../src/app/types/initiativeTypes';
import type { LevelLink, SceneLevel } from '../../../../src/app/types/sceneLevelTypes';
import { ALIAS, ANA, BEN, SCENE, STORE_FACTORY, table as realTable, type StoreFactory, type Table } from './realStore.ts';

const { createViewAtlasStore } = (await import(/* @vite-ignore */ STORE_FACTORY)) as { createViewAtlasStore: StoreFactory };

type Point = { readonly x: number; readonly y: number };
type Turn = Parameters<typeof movedThisTurn>[0];
const at = (column: number, row = 1): Point => ({ x: column * 70 + 35, y: row * 70 + 35 });
/** Five feet for each cell along x or y, whichever is more. */
const feet = (path: readonly Point[]): number => path.slice(1).reduce((sum, p, i) => sum + Math.max(Math.abs(p.x - path[i]!.x), Math.abs(p.y - path[i]!.y)), 0) / 70 * 5;
const FIGHT = { isActive: true, round: 1, entries: ['ogre', 'wolf', 'bear'].map((id) => ({ id: `e-${id}`, tokenId: id, isActive: true })) } as unknown as InitiativeState;

interface Made {
  readonly owners?: Readonly<Record<string, string>>;
  /** How far each token may go in the turn, in feet; without, nothing limits it. */
  readonly speed?: number;
  readonly more?: Partial<MoveContext>;
  readonly tokens?: Readonly<Record<string, Partial<TokenEntity>>>;
}

/** Ana's ogre at column 1 and her wolf, which follows it, at column 0, in a fight that counts what each moves. */
function table({ owners = { ogre: ANA, wolf: ANA, bear: BEN }, speed, more = {}, tokens = {} }: Made = {}): Table {
  let t: Table | null = null;
  const moved = (id: string): number => (t === null ? 0 : movedThisTurn(t.store.getState() as Turn, id));
  t = realTable(createViewAtlasStore, () => null, () => false, (_id, path) => feet(path), {
    owners, ...(speed !== undefined && { moveLeft: (id) => Math.max(0, speed - moved(id)), wayCost: (_id, path) => feet(path) }), ...more,
  });
  runUntracked(t.store, () => t.store.setState((draft) => {
    (draft as { initiative?: InitiativeState }).initiative = FIGHT;
    Object.assign(draft.objects.tokens.wolf!, at(0), { follows: 'ogre' });
    for (const [id, changes] of Object.entries(tokens)) Object.assign(draft.objects.tokens[id]!, changes);
  }));
  t.history.getState().clear();
  return t;
}
const token = ({ store }: Table, id: string): TokenEntity => store.getState().objects.tokens[id]!;
const place = (t: Table, id: string): Point => ({ x: token(t, id).x, y: token(t, id).y });
const spent = (t: Table, id: string): number => movedThisTurn(t.store.getState() as Turn, id);
const move = (id: keyof typeof ALIAS, to: Point, group: readonly MovedToken[] = []): PlayerMove => ({ t: 'move', scene: SCENE, id: ALIAS[id], ...to, ...(group.length > 0 && { with: group }) });
const drag = (id: keyof typeof ALIAS, to: Point, group: readonly MovedToken[] = []): PlayerDrag => ({ ...move(id, to, group), t: 'drag' });
const cancel = (id: keyof typeof ALIAS): Parameters<Table['moves']['dragCancel']>[1] => ({ t: 'drag-cancel', scene: SCENE, id: ALIAS[id] });

describe('what a follower moves is its own movement of the turn, from where it stood before', () => {
  it('counts it with the leader\'s drop, and gives it back with it', () => {
    const t = table();
    t.moves.drag(ANA, drag('ogre', at(5)));
    t.moves.receive(ANA, move('ogre', at(5)));
    expect([place(t, 'wolf'), spent(t, 'ogre'), spent(t, 'wolf')]).toEqual([at(4), 20, 20]);
    t.history.getState().undo();
    expect([place(t, 'wolf'), spent(t, 'wolf')]).toEqual([at(0), 0]);
  });

  it('gives none for free to one taken by itself while it comes along: dropped, it moved all that way, and the leader\'s cancel leaves it', () => {
    const t = table({ speed: 30 });
    t.moves.drag(ANA, drag('ogre', at(7)));
    expect(place(t, 'wolf')).toEqual(at(6));
    t.moves.drag(ANA, drag('wolf', at(12)));
    expect(place(t, 'wolf').x).toBeLessThan(at(7).x);
    t.moves.receive(ANA, move('wolf', at(12)));
    expect([place(t, 'wolf'), spent(t, 'wolf')]).toEqual([at(6), 30]);
    t.moves.dragCancel(ANA, cancel('ogre'));
    expect([place(t, 'ogre'), place(t, 'wolf')]).toEqual([at(1), at(6)]);
  });

  it('brings one taken by itself back to where it stood before all of it when its own drag is called off', () => {
    const t = table({ owners: { ogre: ANA, wolf: BEN } });
    t.moves.drag(ANA, drag('ogre', at(7)));
    t.moves.drag(BEN, drag('wolf', at(9, 4)));
    t.moves.dragCancel(BEN, cancel('wolf'));
    expect(place(t, 'wolf')).toEqual(at(0));
    t.moves.receive(ANA, move('ogre', at(7)));
    expect([place(t, 'wolf'), spent(t, 'wolf')]).toEqual([at(6), 30]);
    expect(t.history.getState().pastStates).toHaveLength(1);
  });

  it('counts a step of the keys of one that comes along from there too', () => {
    const t = table({ owners: { ogre: ANA, wolf: BEN }, speed: 30 });
    t.moves.drag(ANA, drag('ogre', at(7)));
    t.moves.receive(BEN, move('wolf', at(7)));
    expect([place(t, 'wolf'), spent(t, 'wolf')]).toEqual([at(6), 30]);
    expect(t.sent.at(-1)).toMatchObject({ to: BEN, body: { t: 'move-refused', reason: 'limit' } });
  });
});

describe('who comes along', () => {
  it('is no token of the same drag, whichever of them the player holds: each lands where it was put, once', () => {
    for (const live of [true, false]) {
      const t = table();
      const group = [{ id: ALIAS.ogre, ...at(4, 5) }];
      if (live) t.moves.drag(ANA, drag('wolf', at(3, 5), group));
      t.moves.receive(ANA, move('wolf', at(3, 5), group));
      expect([place(t, 'wolf'), place(t, 'ogre')]).toEqual([at(3, 5), at(4, 5)]);
      expect([spent(t, 'wolf'), spent(t, 'ogre')]).toEqual([20, 20]);
      expect(t.history.getState().pastStates).toHaveLength(1);
    }
  });

  it('is none another player holds', () => {
    const t = table({ owners: { ogre: ANA, wolf: BEN } });
    t.moves.drag(BEN, drag('wolf', at(9, 9)));
    t.moves.receive(ANA, move('ogre', at(5)));
    expect([place(t, 'ogre'), place(t, 'wolf')]).toEqual([at(5), at(9, 9)]);
  });

  it('is nobody behind a leader that stays in its cell, nor behind one that stays itself', () => {
    const far = table({ tokens: { wolf: at(20) } });
    far.moves.receive(ANA, move('ogre', { x: at(1).x + 10, y: at(1).y }));
    far.moves.receive(ANA, move('ogre', at(1)));
    expect([place(far, 'wolf'), spent(far, 'wolf')]).toEqual([at(20), 0]);
    // The bear follows the wolf, which waits for its turn.
    const t = table({ tokens: { bear: { ...at(0, 2), follows: 'wolf' } }, more: { outOfTurn: (id) => id === 'wolf' } });
    t.moves.receive(ANA, move('ogre', at(6)));
    expect([place(t, 'ogre'), place(t, 'wolf'), place(t, 'bear')]).toEqual([at(6), at(0), at(0, 2)]);
  });

  it('goes back where it stood once it follows no longer in the middle of a drag', () => {
    const t = table();
    t.moves.drag(ANA, drag('ogre', at(6)));
    t.store.setState((draft) => { delete draft.objects.tokens.wolf!.follows; });
    t.moves.receive(ANA, move('ogre', at(6)));
    expect([place(t, 'ogre'), place(t, 'wolf'), spent(t, 'wolf')]).toEqual([at(6), at(0), 0]);
  });

  it('is no token hidden from players', () => {
    const t = table({ tokens: { wolf: { isHidden: true } } });
    t.moves.drag(ANA, drag('ogre', at(5)));
    expect(t.moves.draggerOf('wolf')).toBeUndefined();
    t.moves.receive(ANA, move('ogre', at(5)));
    expect([place(t, 'ogre'), place(t, 'wolf')]).toEqual([at(5), at(0)]);
  });
});

describe('a follower and the levels of a scene', () => {
  const LEVELS: SceneLevel[] = ['ground', 'upper'].map((id, index) => ({ id, name: id, elevation: { bottom: index * 10, top: index * 10 + 10 }, background: null }));
  const STAIRS: LevelLink = { id: 'stairs', kind: 'level-link', polygon: [{ x: 280, y: 70 }, { x: 350, y: 70 }, { x: 350, y: 140 }, { x: 280, y: 140 }], levels: ['ground', 'upper'] };
  function levels(tokens: Made['tokens']): Table {
    const t = table({ tokens });
    runUntracked(t.store, () => t.store.setState((draft) => {
      (draft as unknown as { levels: SceneLevel[] }).levels = LEVELS;
      draft.objects.levelLinks = { stairs: STAIRS };
    }));
    return t;
  }

  it('stays on a level its leader is not on', () => {
    const t = levels({ ogre: { level: 'ground' }, wolf: { level: 'upper' } });
    t.moves.receive(ANA, move('ogre', at(8)));
    expect([place(t, 'ogre'), place(t, 'wolf')]).toEqual([at(8), at(0)]);
  });

  it('walks past stairs its leader walked past, dragged and stepped', () => {
    for (const live of [true, false]) {
      const t = levels({ ogre: { level: 'ground' }, wolf: { level: 'ground' } });
      if (live) t.moves.drag(ANA, drag('ogre', at(5)));
      t.moves.receive(ANA, move('ogre', at(5)));
      expect([place(t, 'wolf'), token(t, 'wolf').level, token(t, 'ogre').level]).toEqual([at(4), 'ground', 'ground']);
      expect(token(t, 'wolf').layer).toBeLessThan(token(t, 'ogre').layer!);
    }
  });
});

describe('what a player\'s way may name', () => {
  const WALLED = { walls: sceneWalls({ w: { id: 'w', kind: 'wall', type: 'solid', p1: { x: 490, y: 0 }, p2: { x: 490, y: 1500 } } }, true, { width: 2000, height: 1500 }) };
  const via = [[455, -100], [735, -100]] as const;

  it('is no corner off the map, around a wall that ends at its edge', () => {
    const t = table({ more: WALLED });
    t.moves.drag(ANA, { ...drag('ogre', at(12)), via });
    expect(place(t, 'ogre')).toEqual(at(1));
    t.moves.receive(ANA, { ...move('ogre', at(12)), via });
    expect(place(t, 'ogre')).toEqual(at(1));
    expect(t.sent.at(-1)).toMatchObject({ body: { t: 'move-refused' } });
    t.moves.receive(ANA, move('wolf', at(2), [{ id: ALIAS.ogre, ...at(12), via }]));
    expect([place(t, 'wolf'), place(t, 'ogre')]).toEqual([at(2), at(1)]);
  });

  it('is no more corners than a page sends, over all tokens of the message', () => {
    const ways = (count: number): PlayerMove => move('ogre', at(3), Array.from({ length: 4 }, (_, index) => ({ id: String(index + 1).repeat(24).slice(0, 23) + 'a', ...at(4), via: Array.from({ length: count }, () => [1, 2] as const) })));
    expect(parsePlayerMessage(ways(24))).toEqual(ways(24));
    expect(parsePlayerMessage(ways(25))).toBeNull();
  });
});

describe('the writes of players\' drags', () => {
  afterEach(() => vi.restoreAllMocks());

  it('are one for a message and one for the drop, however many tokens it names', () => {
    const t = table({ tokens: { wolf: { follows: undefined }, bear: {} }, owners: { ogre: ANA, wolf: ANA, bear: ANA } });
    const group = (row: number): MovedToken[] => [{ id: ALIAS.wolf, ...at(3, row) }, { id: ALIAS.bear, ...at(5, row) }];
    t.moves.drag(ANA, drag('ogre', at(4, 2), group(2)));
    const write = vi.spyOn(t.store, 'setState');
    t.moves.drag(ANA, drag('ogre', at(4, 3), group(3)));
    expect(write).toHaveBeenCalledTimes(1);
    write.mockClear();
    t.moves.receive(ANA, move('ogre', at(4, 4), group(4)));
    expect(write).toHaveBeenCalledTimes(1);
    expect(['ogre', 'wolf', 'bear'].map((id) => place(t, id))).toEqual([at(4, 4), at(3, 4), at(5, 4)]);
  });
});
