import type { MovedToken, PlayerDrag, PlayerMove } from '../../../../src/app/online/protocol/index.ts';
import { describe, expect, it } from 'vitest';
import type { MoveContext } from '../../../../src/app/online/gm/moveCheck.ts';
import { runUntracked } from '../../../../src/app/stores/history';
import { ALIAS, ANA, BEN, SCENE, STORE_FACTORY, table as realTable, type StoreFactory, type Table } from './realStore.ts';

const { createViewAtlasStore } = (await import(/* @vite-ignore */ STORE_FACTORY)) as { createViewAtlasStore: StoreFactory };

type Point = { readonly x: number; readonly y: number };
type Tokens = Partial<Record<keyof typeof ALIAS, Point>>;
const at = (column: number, row = 1): Point => ({ x: column * 70 + 35, y: row * 70 + 35 });
/** A place off the map: no player puts a token there. */
const OFF: Point = { x: -500, y: -500 };

/**
 * Ana's ogre at column 1 and her wolf at column 2 on row 3, Ben's bear at column 4. The GM has moved
 * the bear to column 9 and taken that back, so they can redo it.
 */
function table(follows: Readonly<Record<string, string>> = {}, more: Partial<MoveContext> = {}): Table {
  const t = realTable(createViewAtlasStore, () => null, () => false, undefined, { owners: { ogre: ANA, wolf: ANA, bear: BEN }, ...more });
  runUntracked(t.store, () => t.store.setState((draft) => {
    Object.assign(draft.objects.tokens.wolf!, at(2, 3));
    for (const [id, leader] of Object.entries(follows)) draft.objects.tokens[id]!.follows = leader;
  }));
  t.history.getState().clear();
  t.store.getState().moveToken('bear', at(9).x, at(9).y);
  t.history.getState().undo();
  return t;
}
const place = ({ store }: Table, id: string): Point => {
  const { x, y } = store.getState().objects.tokens[id]!;
  return { x, y };
};
/** A message of tokens, the first of them the one its player holds. */
function named(tokens: Tokens): Omit<PlayerMove, 't'> {
  const [first, ...others] = Object.entries(tokens).map(([id, to]): MovedToken => ({ id: ALIAS[id as keyof typeof ALIAS], ...to }));
  return { scene: SCENE, ...first!, ...(others.length > 0 && { with: others }) };
}
const move = (tokens: Tokens): PlayerMove => ({ t: 'move', ...named(tokens) });
const drag = (tokens: Tokens): PlayerDrag => ({ t: 'drag', ...named(tokens) });
const stacks = ({ history }: Table): readonly [number, number] => [history.getState().pastStates.length, history.getState().futureStates.length];

/** Nothing is left of the message: every token where it stood, no step to undo, no hold, and the GM's redo still does what it did. */
function untouched(t: Table): void {
  expect([place(t, 'ogre'), place(t, 'wolf'), place(t, 'bear')]).toEqual([at(1), at(2, 3), at(4)]);
  expect(stacks(t)).toEqual([0, 1]);
  expect(t.store.getState().heldTokens).toEqual({});
  t.history.getState().redo();
  expect([place(t, 'ogre'), place(t, 'wolf'), place(t, 'bear')]).toEqual([at(1), at(2, 3), at(9)]);
}

describe('a refused move leaves no trace in the GM\'s undo', () => {
  const none: Readonly<Record<string, string>> = {};
  it.each<[string, { readonly follows: Readonly<Record<string, string>>; readonly dragged: Tokens | null; readonly dropped: Tokens }]>([
    ['one token stepped', { follows: none, dragged: null, dropped: { ogre: OFF } }],
    ['one token dragged', { follows: none, dragged: { ogre: at(5) }, dropped: { ogre: OFF } }],
    ['one token dragged with one that follows it', { follows: { wolf: 'ogre' }, dragged: { ogre: at(8) }, dropped: { ogre: OFF } }],
    ['a group stepped', { follows: none, dragged: null, dropped: { ogre: OFF, wolf: OFF } }],
    ['a group dragged', { follows: none, dragged: { ogre: at(5), wolf: at(6, 3) }, dropped: { ogre: OFF, wolf: OFF } }],
    ['a group dragged of which one follows the other', { follows: { wolf: 'ogre' }, dragged: { ogre: at(5), wolf: at(6, 3) }, dropped: { ogre: OFF, wolf: OFF } }],
    ['one dragged and one stepped', { follows: none, dragged: { ogre: at(5) }, dropped: { ogre: OFF, wolf: OFF } }],
    ['one dragged and another player\'s named', { follows: none, dragged: { ogre: at(5) }, dropped: { ogre: OFF, bear: at(7) } }],
  ])('for %s', (_shape, { follows, dragged, dropped }) => {
    const t = table(follows);
    if (dragged !== null) t.moves.drag(ANA, drag(dragged));
    t.moves.receive(ANA, move(dropped));
    expect(t.sent.map(({ body }) => body.t)).toEqual(Object.keys(dropped).map(() => 'move-refused'));
    untouched(t);
  });

  it('for tokens dragged with no movement left, dropped beyond it', () => {
    const t = table({}, { moveLeft: () => 0, wayCost: (_id, path) => path.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - path[i]!.x, p.y - path[i]!.y), 0) });
    t.moves.drag(ANA, drag({ ogre: at(5), wolf: at(6, 3) }));
    t.moves.receive(ANA, move({ ogre: at(5), wolf: at(6, 3) }));
    t.moves.drag(ANA, drag({ ogre: at(5) }));
    t.moves.receive(ANA, move({ ogre: at(5) }));
    // A way that leads back to where it began lands where it was asked to
    t.moves.drag(ANA, drag({ ogre: at(5) }));
    t.moves.receive(ANA, { ...move({ ogre: at(1) }), via: [[at(5).x, at(5).y]] });
    expect(t.sent.map(({ body }) => body.t === 'move-refused' && body.reason)).toEqual(['limit', 'limit', 'limit']);
    untouched(t);
  });

  it('for a drag called off', () => {
    const t = table();
    t.moves.drag(ANA, drag({ ogre: at(5), wolf: at(6, 3) }));
    t.moves.dragCancel(ANA, { t: 'drag-cancel', scene: SCENE, id: ALIAS.ogre, with: [ALIAS.wolf] });
    untouched(t);
  });
});

describe('a taken move', () => {
  it('is one step back, though one of its tokens was dragged, one stepped and one refused', () => {
    const t = table();
    t.moves.drag(ANA, drag({ ogre: at(5) }));
    t.moves.receive(ANA, move({ ogre: at(5), wolf: at(6, 3), bear: at(7) }));
    expect([place(t, 'ogre'), place(t, 'wolf'), place(t, 'bear')]).toEqual([at(5), at(6, 3), at(4)]);
    expect(stacks(t)).toEqual([1, 0]);
    t.history.getState().undo();
    expect([place(t, 'ogre'), place(t, 'wolf')]).toEqual([at(1), at(2, 3)]);
  });

  it('can be undone though another player\'s drag, under way meanwhile, is called off', () => {
    const t = table();
    t.moves.drag(BEN, drag({ bear: at(12) }));
    t.moves.receive(ANA, move({ ogre: at(5) }));
    t.moves.dragCancel(BEN, { t: 'drag-cancel', scene: SCENE, id: ALIAS.bear });
    expect([place(t, 'ogre'), place(t, 'bear')]).toEqual([at(5), at(4)]);
    expect(stacks(t)).toEqual([1, 0]);
    t.history.getState().undo();
    expect([place(t, 'ogre'), place(t, 'bear')]).toEqual([at(1), at(4)]);
  });
});

describe('the cell a way is worked out by', () => {
  it('is a cell\'s size on a map whose grid has none, where a limit would search a way for ever', () => {
    const t = table({ wolf: 'ogre' }, { moveLeft: () => 100, wayCost: (_id, path) => path.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - path[i]!.x, p.y - path[i]!.y), 0) });
    runUntracked(t.store, () => t.store.setState((draft) => {
      Object.assign(draft.grid!, { size: 0, snapToGrid: false });
    }));
    t.moves.receive(ANA, move({ ogre: at(9) }));
    expect(place(t, 'ogre').x).toBeGreaterThan(at(1).x);
    expect(place(t, 'ogre').x - at(1).x).toBeLessThanOrEqual(100);
  });
});
