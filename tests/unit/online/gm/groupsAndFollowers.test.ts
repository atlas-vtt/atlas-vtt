import type { MovedToken, PlayerDrag, PlayerMove } from '../../../../src/app/online/protocol/index.ts';
import { parsePlayerMessage } from '../../../../src/app/online/protocol/index.ts';
import { describe, expect, it } from 'vitest';
import { PlayerFollows } from '../../../../src/app/online/gm/playerFollows.ts';
import { sceneWalls } from '../../../../src/app/online/gm/moveCheck.ts';
import { runUntracked } from '../../../../src/app/stores/history';
import type { WallSegment } from '../../../../src/app/types/wallTypes';
import { WaitingWrites } from '../../../../src/app/online/gm/waitingWrites.ts';
import { ALIAS, ANA, BEN, REAL_TIMERS, SCENE, STORE_FACTORY, table as realTable, type StoreFactory, type Table } from './realStore.ts';

const { createViewAtlasStore } = (await import(/* @vite-ignore */ STORE_FACTORY)) as { createViewAtlasStore: StoreFactory };

type Point = { readonly x: number; readonly y: number };
const at = (column: number, row = 1): Point => ({ x: column * 70 + 35, y: row * 70 + 35 });
const MAP = { width: 2000, height: 1500 };
/** Ana's ogre at column 1 and her wolf at column 2 on row 3, Ben's bear at column 4. */
function table(walls: readonly (readonly [number, number, number, number])[] = [], follows: Readonly<Record<string, string>> = {}): Table {
  const built = Object.fromEntries(walls.map(([x1, y1, x2, y2], index) => [`w${index}`, { id: `w${index}`, kind: 'wall', type: 'solid', p1: { x: x1, y: y1 }, p2: { x: x2, y: y2 } } satisfies WallSegment]));
  const t = realTable(createViewAtlasStore, () => sceneWalls(built, true, MAP), () => false, undefined, { owners: { ogre: ANA, wolf: ANA, bear: BEN } });
  runUntracked(t.store, () => t.store.setState((draft) => {
    Object.assign(draft.objects.tokens.wolf!, at(2, 3));
    for (const [id, leader] of Object.entries(follows)) draft.objects.tokens[id]!.follows = leader;
  }));
  t.history.getState().clear();
  return t;
}
const place = ({ store }: Table, id: string): Point => {
  const { x, y } = store.getState().objects.tokens[id]!;
  return { x, y };
};
const steps = ({ history }: Table): number => history.getState().pastStates.length;
const move = (to: Point, group: readonly MovedToken[] = []): PlayerMove => ({ t: 'move', scene: SCENE, id: ALIAS.ogre, ...to, ...(group.length > 0 && { with: group }) });
const drag = (to: Point, group: readonly MovedToken[] = []): PlayerDrag => ({ ...move(to, group), t: 'drag' });

describe('several tokens a player moves together', () => {
  it('land together in one undo step', () => {
    const t = table();
    t.moves.drag(ANA, drag(at(3), [{ id: ALIAS.wolf, ...at(4, 3) }]));
    expect([place(t, 'ogre'), place(t, 'wolf')]).toEqual([at(3), at(4, 3)]);
    t.moves.receive(ANA, move(at(5), [{ id: ALIAS.wolf, ...at(6, 3) }]));
    expect([place(t, 'ogre'), place(t, 'wolf')]).toEqual([at(5), at(6, 3)]);
    expect(steps(t)).toBe(1);
    t.history.getState().undo();
    expect([place(t, 'ogre'), place(t, 'wolf')]).toEqual([at(1), at(2, 3)]);
    // A step of the keys has no drag before it.
    t.moves.receive(ANA, move(at(2), [{ id: ALIAS.wolf, ...at(3, 3) }]));
    expect([place(t, 'ogre'), place(t, 'wolf')]).toEqual([at(2), at(3, 3)]);
    expect(steps(t)).toBe(1);
  });

  it('are each checked by themselves: one at a wall and another player\'s stay, the rest go', () => {
    const t = table([[210, 210, 210, 280]]);
    t.moves.receive(ANA, move(at(4), [{ id: ALIAS.wolf, ...at(5, 3) }, { id: ALIAS.bear, ...at(9, 9) }]));
    expect(place(t, 'ogre')).toEqual(at(4));
    expect(place(t, 'wolf')).toEqual(at(2, 3));
    expect(place(t, 'bear')).toEqual({ x: 315, y: 105 });
    expect(t.sent.map(({ body }) => body.t === 'move-refused' && body.id)).toEqual([ALIAS.bear, ALIAS.wolf]);
  });

  it('go back together when the drag is called off', () => {
    const t = table();
    t.moves.drag(ANA, drag(at(3), [{ id: ALIAS.wolf, ...at(4, 3) }]));
    t.moves.dragCancel(ANA, { t: 'drag-cancel', scene: SCENE, id: ALIAS.ogre, with: [ALIAS.wolf] });
    expect([place(t, 'ogre'), place(t, 'wolf')]).toEqual([at(1), at(2, 3)]);
    expect(steps(t)).toBe(0);
  });
});

describe('a token that follows another', () => {
  it('comes along behind on the leader\'s way, live and at the drop, in the drop\'s undo step', () => {
    const t = table([], { wolf: 'ogre' });
    for (const column of [2, 4, 6]) t.moves.drag(ANA, drag(at(column)));
    expect(place(t, 'wolf').x).toBeGreaterThan(at(4).x);
    expect(t.moves.draggerOf('wolf')).toBe(ANA);
    t.moves.receive(ANA, move(at(6)));
    expect([place(t, 'ogre'), place(t, 'wolf')]).toEqual([at(6), at(5)]);
    expect(steps(t)).toBe(1);
    t.history.getState().undo();
    expect([place(t, 'ogre'), place(t, 'wolf')]).toEqual([at(1), at(2, 3)]);
    expect(t.store.getState().heldTokens).toEqual({});
  });

  it('goes back with a drag called off, and moves by itself when it is taken', () => {
    const t = table([], { wolf: 'ogre' });
    t.moves.drag(ANA, drag(at(6)));
    t.moves.dragCancel(ANA, { t: 'drag-cancel', scene: SCENE, id: ALIAS.ogre });
    expect([place(t, 'ogre'), place(t, 'wolf')]).toEqual([at(1), at(2, 3)]);
    t.moves.receive(ANA, { ...move(at(9, 9)), id: ALIAS.wolf });
    expect([place(t, 'ogre'), place(t, 'wolf')]).toEqual([at(1), at(9, 9)]);
  });

  it('never comes through a wall: behind one it waits', () => {
    const t = table([[0, 175, 2000, 175]], { wolf: 'ogre' });
    t.moves.receive(ANA, move(at(6)));
    expect([place(t, 'ogre'), place(t, 'wolf')]).toEqual([at(6), at(2, 3)]);
  });
});

describe('a player\'s word that a token follows', () => {
  const follows = (t: Table, claimed = true, paused = false): PlayerFollows => new PlayerFollows(t.store, { context: () => ({ ...t.context(), paused: () => paused }), writes: new WaitingWrites(t.store, REAL_TIMERS).lane(), now: () => Date.now(), playerToken: () => claimed });
  const leaderOf = ({ store }: Table, id: string): string | undefined => store.getState().objects.tokens[id]?.follows;
  const say = (id: string, leader: string | null) => ({ t: 'follow', scene: SCENE, id, leader }) as const;

  it('ties their own token to one they see, one undo step, and lets it go', () => {
    const t = table();
    follows(t).receive(ANA, say(ALIAS.wolf, ALIAS.bear));
    expect(leaderOf(t, 'wolf')).toBe('bear');
    expect(steps(t)).toBe(1);
    follows(t).receive(ANA, say(ALIAS.wolf, null));
    expect(leaderOf(t, 'wolf')).toBeUndefined();
  });

  it('is not taken while the GM paused play, neither tied nor let go', () => {
    const t = table([], { ogre: 'wolf' });
    follows(t, true, true).receive(ANA, say(ALIAS.wolf, ALIAS.bear));
    follows(t, true, true).receive(ANA, say(ALIAS.ogre, null));
    expect([leaderOf(t, 'wolf'), leaderOf(t, 'ogre')]).toEqual([undefined, 'wolf']);
    expect(steps(t)).toBe(0);
  });

  it('is not taken for another\'s token, for the GM\'s creature, or in a ring', () => {
    const t = table([], { ogre: 'wolf' });
    follows(t).receive(ANA, say(ALIAS.bear, ALIAS.ogre));
    follows(t).receive(ANA, say(ALIAS.wolf, ALIAS.ogre));
    follows(t, false).receive(ANA, say(ALIAS.wolf, ALIAS.bear));
    follows(t).receive(ANA, say(ALIAS.wolf, '9'.repeat(24)));
    expect([leaderOf(t, 'bear'), leaderOf(t, 'wolf')]).toEqual([undefined, undefined]);
    expect(steps(t)).toBe(0);
  });

  it('is read only in its shape, and so are a move\'s corners and its group', () => {
    expect(parsePlayerMessage(say(ALIAS.wolf, ALIAS.bear))).toEqual(say(ALIAS.wolf, ALIAS.bear));
    expect(parsePlayerMessage(say(ALIAS.wolf, ALIAS.wolf))).toBeNull();
    const sent = move(at(3), [{ id: ALIAS.wolf, ...at(4), via: [[1, 2]] }]);
    expect(parsePlayerMessage(sent)).toEqual(sent);
    expect(parsePlayerMessage({ ...sent, via: [[1, 'x']], with: [{ id: ALIAS.ogre, ...at(4) }] })).toEqual(move(at(3)));
    expect(parsePlayerMessage({ ...sent, with: Array.from({ length: 25 }, () => ({ id: ALIAS.wolf, ...at(4) })) })).toEqual(move(at(3)));
  });
});
