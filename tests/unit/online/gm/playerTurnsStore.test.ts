import type { PlayerDrag, PlayerMove, PlayerTurn } from '../../../../src/app/online/protocol/index.ts';
import { describe, expect, it } from 'vitest';
import { holdTokens } from '../../../../src/app/lighting/sightOnDrop';
import { beginHistoryTransaction, endHistoryTransaction } from '../../../../src/app/stores/history';
import { MOVE_BURST } from '../../../../src/app/online/gm/moveCheck.ts';
import { ALIAS, ANA, BEN, SCENE, STORE_FACTORY, table as realTable, type StoreFactory } from './realStore.ts';

const { createViewAtlasStore } = (await import(/* @vite-ignore */ STORE_FACTORY)) as { createViewAtlasStore: StoreFactory };
const table = (outOfTurn?: (tokenId: string) => boolean): ReturnType<typeof realTable> => realTable(createViewAtlasStore, () => null, outOfTurn);

const turn = (rotation: number, id: string = ALIAS.ogre): PlayerTurn => ({ t: 'turn', scene: SCENE, id, rotation });
const refused = (id: string = ALIAS.ogre, reason?: 'turn' | 'paused'): unknown => ({ t: 'turn-refused', scene: SCENE, id, ...(reason && { reason }) });

describe('a player\'s turn of their token on the real Atlas store', () => {
  it('turns it as one undo step of its own, leaving its place and every other token as they were', () => {
    const { store, history, turns, sent } = table();
    const before = store.getState().objects.tokens;
    turns.receive(ANA, turn(135));
    const after = store.getState().objects.tokens;
    expect(after.ogre?.rotation).toBe(135);
    expect([after.ogre?.x, after.ogre?.y, after.ogre?.layer]).toEqual([105, 105, 0]);
    expect(after.bear).toBe(before.bear);
    expect(history.getState().pastStates).toHaveLength(1);
    expect(sent).toEqual([]);

    history.getState().undo();
    expect(store.getState().objects.tokens.ogre?.rotation).toBeUndefined();
  });

  it('writes nothing and says nothing for a turn to the way the token already looks, 360 being upright', () => {
    const { store, history, turns, sent } = table();
    const before = store.getState().objects.tokens;
    turns.receive(ANA, turn(0));
    turns.receive(ANA, turn(360));
    expect(store.getState().objects.tokens).toBe(before);
    turns.receive(ANA, turn(90));
    turns.receive(ANA, turn(90));
    expect(history.getState().pastStates).toHaveLength(1);
    expect(sent).toEqual([]);
  });

  it('refuses another player\'s token and a token out of its turn, writing nothing and telling only the sender', () => {
    const { store, history, turns, sent } = table((tokenId) => tokenId === 'ogre');
    turns.receive(BEN, turn(90));
    turns.receive(ANA, turn(90));
    turns.receive(BEN, turn(90, ALIAS.bear));
    expect(sent).toEqual([{ body: refused(), to: BEN }, { body: refused(ALIAS.ogre, 'turn'), to: ANA }]);
    expect(store.getState().objects.tokens.ogre?.rotation).toBeUndefined();
    expect(store.getState().objects.tokens.bear?.rotation).toBe(90);
    expect(history.getState().pastStates).toHaveLength(1);
  });

  it('refuses while the GM holds tokens, without waiting for the GM\'s drop', () => {
    const { store, history, turns, sent } = table();
    holdTokens(store, ['bear']);
    turns.receive(ANA, turn(90));
    holdTokens(store, []);
    expect(store.getState().objects.tokens.ogre?.rotation).toBeUndefined();
    expect(history.getState().pastStates).toHaveLength(0);
    expect(sent).toEqual([{ body: refused(), to: ANA }]);
  });

  it('refuses while the player\'s own drag holds that token, and turns it once the drag is put down', () => {
    const { store, moves, turns, sent } = table();
    const drag: PlayerDrag = { t: 'drag', scene: SCENE, id: ALIAS.ogre, x: 200, y: 140 };
    moves.drag(ANA, drag);
    turns.receive(ANA, turn(90));
    expect(store.getState().objects.tokens.ogre?.rotation).toBeUndefined();
    expect(sent).toEqual([{ body: refused(), to: ANA }]);
    const drop: PlayerMove = { ...drag, t: 'move' };
    moves.receive(ANA, drop);
    turns.receive(ANA, turn(90));
    expect(store.getState().objects.tokens.ogre?.rotation).toBe(90);
  });

  it('refuses while another player drags another token, so the turn neither joins that drag\'s undo step nor goes with a drag put back', () => {
    const { store, history, moves, turns, sent } = table();
    const drag: PlayerDrag = { t: 'drag', scene: SCENE, id: ALIAS.bear, x: 400, y: 300 };
    moves.drag(BEN, drag);
    turns.receive(ANA, turn(90));
    expect(store.getState().objects.tokens.ogre?.rotation).toBeUndefined();
    expect(sent).toEqual([{ body: refused(), to: ANA }]);
    moves.dragCancel(BEN, { t: 'drag-cancel', scene: SCENE, id: ALIAS.bear });
    expect(history.getState().pastStates).toHaveLength(0);
    turns.receive(ANA, turn(90));
    expect(store.getState().objects.tokens.ogre?.rotation).toBe(90);
    expect(history.getState().pastStates).toHaveLength(1);
  });

  it('refuses while the GM has an undo step open, as while the GM turns tokens the selection holds', () => {
    const { store, history, turns, sent } = table();
    beginHistoryTransaction(store);
    store.getState().updateTokens([{ id: 'bear', changes: { rotation: 45 } }]);
    turns.receive(ANA, turn(90));
    endHistoryTransaction(store);
    expect(store.getState().objects.tokens.ogre?.rotation).toBeUndefined();
    expect(history.getState().pastStates).toHaveLength(1);
    expect(sent).toEqual([{ body: refused(), to: ANA }]);
  });

  it('keeps a rate of its own per player: a burst, then refused without a reason; the moves\' rate is apart', () => {
    const { store, moves, turns, sent } = table();
    for (let count = 0; count < MOVE_BURST + 4; count += 1) moves.receive(ANA, { t: 'move', scene: SCENE, id: ALIAS.ogre, x: 700 + count, y: 300 });
    sent.length = 0;
    for (let count = 1; count <= MOVE_BURST; count += 1) turns.receive(ANA, turn(count * 10));
    expect(store.getState().objects.tokens.ogre?.rotation).toBe(MOVE_BURST * 10);
    expect(sent).toEqual([]);
    turns.receive(ANA, turn(5));
    expect(store.getState().objects.tokens.ogre?.rotation).toBe(MOVE_BURST * 10);
    expect(sent).toEqual([{ body: refused(), to: ANA }]);
    turns.receive(BEN, turn(45, ALIAS.bear));
    expect(store.getState().objects.tokens.bear?.rotation).toBe(45);
  });
});
