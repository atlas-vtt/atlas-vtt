// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { WaitingWrites } from '../../../src/app/online/gm/waitingWrites.ts';
import { inRestTurn } from '../../../src/app/recovery/restTurn';
import { createViewAtlasStore, type ViewAtlasStore } from '../../../src/app/storeFactory';
import { abandonHistoryTransaction, beginHistoryTransaction, endHistoryTransaction, getHistoryStore, runHistoryTransaction } from '../../../src/app/stores/history';
import type { Character } from '../../../src/app/types';
import { createInMemoryApp } from '../../mocks/inMemoryVault';
import { REAL_TIMERS } from '../online/gm/realStore';

/** A rest while somebody drags a token, on Atlas's own store with its history. */

const views = vi.hoisted(() => ({ open: [] as unknown[] }));
vi.mock('../../../src/app/services/collectionScenes', () => ({ openMapViews: () => views.open }));

afterEach(() => {
  views.open = [];
});

const { app } = createInMemoryApp();
const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 10));

interface Table {
  readonly store: ViewAtlasStore;
  hp(): number | undefined;
  wolf(): number | undefined;
  setHp(current: number): void;
  /** Mira heals to full by a rest that starts from the number she has by then. */
  rest(): Promise<number | undefined>;
  undo(): void;
}

function table(): Table {
  const store = createViewAtlasStore(app, `rest-turn-${Math.random()}`);
  const token = (id: string): Character => ({ id, kind: 'character', name: id, imagePath: '', x: 0, y: 0, resources: { hp: { current: 7, max: 12 } } });
  store.setState({ persistenceEnabled: false, objects: { ...store.getState().objects, tokens: { mira: token('mira'), wolf: token('wolf') } } });
  getHistoryStore(store)?.getState().clear();
  views.open = [{ getStore: () => store }];
  const hp = (): number | undefined => store.getState().objects.tokens.mira?.resources?.hp?.current;
  const setHp = (current: number): void => runHistoryTransaction(store, () => store.getState().updateTokens([{ id: 'mira', changes: { resources: { hp: { current, max: 12 } } } }]));
  return {
    store, hp, setHp,
    wolf: () => store.getState().objects.tokens.wolf?.x,
    rest: () => inRestTurn(app, async () => {
      const before = hp();
      setHp(12);
      return Promise.resolve(before);
    }),
    undo: () => getHistoryStore(store)?.getState().undo(),
  };
}

const drag = (store: ViewAtlasStore): void => {
  beginHistoryTransaction(store);
  store.getState().updateToken('wolf', { x: 300 });
};

it('is taken at once while nobody drags', () => {
  const { rest, hp } = table();
  void rest();
  expect(hp()).toBe(12);
});

it.each([['with players\' changes that wait', true], ['with none', false]])('comes behind what was asked before it, each a step of its own, %s', async (_what, isShared) => {
  const { store, rest, hp, wolf, setHp, undo } = table();
  const lane = isShared ? new WaitingWrites(store, REAL_TIMERS).lane() : null;
  drag(store);
  lane?.take({ from: 'ana', write: () => setHp(4) });
  const taken = rest();
  await settled();
  expect(hp()).toBe(7);
  endHistoryTransaction(store);
  expect(await taken).toBe(isShared ? 4 : 7);
  expect([hp(), wolf()]).toEqual([12, 300]);
  undo();
  expect([hp(), wolf()]).toEqual([isShared ? 4 : 7, 300]);
  if (isShared) undo();
  undo();
  expect([hp(), wolf()]).toEqual([7, 0]);
});

it('keeps its step where the drag is called off', async () => {
  const { store, rest, hp, undo } = table();
  new WaitingWrites(store, REAL_TIMERS);
  drag(store);
  const taken = rest();
  abandonHistoryTransaction(store);
  await taken;
  expect(hp()).toBe(12);
  undo();
  expect(hp()).toBe(7);
});

it('says so where it cannot be taken', async () => {
  table();
  await expect(inRestTurn(app, () => Promise.reject(new Error('the note is gone')))).rejects.toThrow('the note is gone');
});

it('says so where taking it fails at once, also after it waited, and holds up no other rest', async () => {
  const { store, rest } = table();
  new WaitingWrites(store, REAL_TIMERS);
  drag(store);
  const failed = inRestTurn(app, () => { throw new Error('no such button'); });
  const next = rest();
  endHistoryTransaction(store);
  await expect(failed).rejects.toThrow('no such button');
  expect(await next).toBe(7);
});

it('is taken, and so is what comes later, where a change before it fails', async () => {
  const { store, rest, setHp, hp } = table();
  const failures: unknown[] = [];
  let run: (() => void) | undefined;
  const writes = new WaitingWrites(store, { now: () => 0, setTimer: (fire) => { run = fire; return 1; }, clearTimer: () => { run = undefined; } });
  const turn = (): void => {
    const fire = run;
    run = undefined;
    try { fire?.(); } catch (error) { failures.push(error); }
  };
  const lane = writes.lane();
  drag(store);
  lane.take({ from: 'ana', write: () => { throw new Error('a listener failed'); } });
  const taken = rest();
  endHistoryTransaction(store);
  turn();
  turn();
  expect(await Promise.race([taken, settled()])).toBe(7);
  expect(failures).toEqual([new Error('a listener failed')]);
  lane.take({ from: 'ana', write: () => setHp(4) });
  expect(hp()).toBe(4);
});
