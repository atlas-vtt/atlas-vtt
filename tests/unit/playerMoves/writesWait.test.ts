// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PlayerDrawings } from '../../../src/app/online/gm/playerDrawings.ts';
import { PlayerFollows } from '../../../src/app/online/gm/playerFollows.ts';
import { PlayerMeasures } from '../../../src/app/online/gm/playerMeasures.ts';
import { MAX_WAITING_WRITES, WaitingWrites } from '../../../src/app/online/gm/waitingWrites.ts';
import { ResourceWrites } from '../../../src/app/online/gm/book/resourceWrites.ts';
import type { ObservedStore, SceneStore } from '../../../src/app/online/gm/atlasView.ts';
import type { SeatSource } from '../../../src/app/online/gm/seatSource.ts';
import { TOKEN_INTERVAL_MS } from '../../../src/app/online/gm/TokenShare.ts';
import { parsePlayerMessage, WRITE_WAIT_MS, type GmMessage } from '../../../src/app/online/protocol/index.ts';
import { HP_RESOURCE } from '../../../src/app/resources/resourceDefinitions';
import { holdTokens } from '../../../src/app/lighting/sightOnDrop';
import { abandonHistoryTransaction, beginHistoryTransaction, endHistoryTransaction } from '../../../src/app/stores/history';
import { installPointerEvents } from '../../helpers/pointerEvents';
import { ALIAS, ANA, BEN, REAL_TIMERS, SCENE } from '../online/gm/realStore';
import { shareHarness, type ShareHarness } from '../online/gm/shareHarness.ts';
import { carry, endRigs, rig, steps, type Rig } from './windowRig';

/** What players ask for while a token is dragged: written once the drag is over, on Atlas's own store with its history. */

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 5));

interface Phones {
  readonly told: GmMessage[];
  readonly hp: (number | null)[];
  now: number;
  paused: boolean;
  scene: string;
  seated: Set<string>;
  send(from: string, message: Record<string, unknown>): void;
  hurt(from: string, tokenId: string, current: number): void;
  /** The number up to which Ana's page is told that its requests were dealt with. */
  seen(): number;
}

function phones({ table }: Rig): Phones {
  const store = table.store as unknown as SceneStore;
  const waits = new WaitingWrites(table.store, { ...REAL_TIMERS, now: () => made.now });
  const writes = waits.lane();
  const now = (): number => made.now;
  const map = (): { width: number; height: number } => ({ width: 2000, height: 1500 });
  const seated = (player: string): boolean => made.seated.has(player);
  const follows = new PlayerFollows(table.store, { writes, context: () => ({ ...table.context(), scene: made.scene, paused: () => made.paused }), now, playerToken: () => true });
  const measures = new PlayerMeasures(store, { writes, now, seated, scene: () => made.scene, map });
  const drawings = new PlayerDrawings(store, { writes, send: (body) => void made.told.push(body), now, allowed: () => true, seated, map, changed: () => undefined });
  drawings.setScene(SCENE);
  const resources = new ResourceWrites(table.store, { writes: waits.lane(), definitions: () => [HP_RESOURCE], ownerOf: (id) => (id === 'ogre' ? ANA : BEN) });
  const made: Phones = {
    told: [], hp: [], now: 0, paused: false, scene: SCENE, seated: new Set([ANA, BEN]),
    send: (from, message) => {
      const read = parsePlayerMessage({ scene: SCENE, ...message });
      if (read?.t === 'follow') follows.receive(from, read);
      else if (read?.t === 'measure-keep' || read?.t === 'measure-drop') measures.receive(from, read);
      else if (read !== null && (read.t === 'draw-add' || read.t === 'draw-points' || read.t === 'draw-erase')) drawings.receive(from, read);
      else throw new Error(`not read: ${JSON.stringify(message)}`);
    },
    hurt: (from, tokenId, current) => resources.write({ kind: 'token', from, tokenId, key: HP_RESOURCE.key, current }, (taken) => made.hp.push(taken)),
    seen: () => drawings.mine(ANA, { drawings: [], texts: [] }).seen,
  };
  return made;
}

const LOOK = { colour: '#e93147', size: 'm' };
const follow = { t: 'follow', id: ALIAS.bear, leader: ALIAS.ogre };
const measure = { t: 'measure-keep', measure: { shape: 'cone', pts: [100, 100, 300, 100] } };
const draw = (n: number, x = 100): Record<string, unknown> => ({ t: 'draw-add', n, mode: 'pen', pts: [x, 100, x + 100, 200, x + 200, 100], look: LOOK });

/** Whom the bear follows, and how many drawings and measurements the scene holds. */
const made = ({ table }: Rig): unknown[] => {
  const { tokens, drawings, measures } = table.store.getState().objects;
  return [tokens.bear?.follows, Object.keys(drawings ?? {}).length, Object.keys(measures ?? {}).length];
};
/** The rig's scene shared at a table with Ana and Ben, who may draw. */
async function shared(r: Rig): Promise<ShareHarness> {
  r.edit((draft) => Object.assign(draft, { background: 'maps/cave.webp' }));
  const seats: SeatSource = { onlinePlayers: () => [ANA, BEN], ownerOf: () => undefined, claimOf: () => null };
  const table = shareHarness({} as never, new Map([['maps/cave.webp', new Uint8Array([1])]]), seats, r.table.store as unknown as ObservedStore);
  table.settings = { ...table.settings, playersDraw: true };
  table.pages.join(ANA, BEN);
  table.share.start();
  await table.advance(TOKEN_INTERVAL_MS);
  return table;
}
const drawnBy = ({ table }: Rig): (string | undefined)[] => Object.values(table.store.getState().objects.drawings).map(({ by }) => by);
const undo = ({ table }: Rig): void => table.history.getState().undo();

/** The ogre dragged from (105, 105) to (245, 105), by the GM's hand as Atlas's own drag runs, or by a finger on the player window. */
const HANDS: Record<string, { take(r: Rig): void; drop(r: Rig): void; cancel(r: Rig): void }> = {
  'the GM\'s hand': {
    take: ({ table: { store } }) => {
      holdTokens(store, ['ogre']);
      store.getState().setIsDragging(true);
      beginHistoryTransaction(store);
      store.getState().moveToken('ogre', 245, 105);
    },
    drop: ({ table: { store } }) => {
      store.getState().setIsDragging(false);
      store.getState().dropTokens([{ id: 'ogre', x: 245, y: 105 }]);
      endHistoryTransaction(store);
      holdTokens(store, []);
    },
    cancel: ({ table: { store } }) => {
      store.getState().setIsDragging(false);
      store.getState().setTokenPositions([{ id: 'ogre', x: 105, y: 105 }]);
      abandonHistoryTransaction(store);
      holdTokens(store, []);
    },
  },
  'a finger on the player window': {
    take: (r) => carry(r, [105, 105], [245, 105]),
    drop: (r) => r.point('pointerup', 245, 105),
    cancel: (r) => r.point('pointercancel', 245, 105),
  },
};

describe.each(Object.entries(HANDS))('what players ask for while %s drags a token', (_whose, hand) => {
  beforeEach(installPointerEvents);
  afterEach(endRigs);

  it('is written once it is dropped, in the order it came from both of them, and undo takes back exactly each, then exactly the move', async () => {
    const r = rig();
    const page = phones(r);
    hand.take(r);
    page.send(BEN, follow);
    page.send(ANA, draw(1));
    page.send(BEN, measure);
    page.send(BEN, draw(1, 500));
    await tick();
    expect(made(r)).toEqual([undefined, 0, 0]);
    // Its page goes on drawing it: it is neither refused nor told as dealt with
    expect([page.told, page.seen()]).toEqual([[], 0]);

    hand.drop(r);
    await tick();
    expect(made(r)).toEqual(['ogre', 2, 1]);
    expect([page.told, page.seen()]).toEqual([[], 1]);
    expect(steps(r)).toBe(5);
    undo(r);
    expect([made(r), drawnBy(r)]).toEqual([['ogre', 1, 1], [ANA]]);
    undo(r);
    expect(made(r)).toEqual(['ogre', 1, 0]);
    undo(r);
    expect(made(r)).toEqual(['ogre', 0, 0]);
    undo(r);
    expect([made(r), r.place('ogre')]).toEqual([[undefined, 0, 0], [245, 105]]);
    undo(r);
    expect(r.place('ogre')).toEqual([105, 105]);
  });

  it('is written too where the drag is called off, with nothing of the drag left to undo', async () => {
    const r = rig();
    const page = phones(r);
    hand.take(r);
    page.send(ANA, draw(1));
    hand.cancel(r);
    await tick();
    expect([made(r), r.place('ogre'), steps(r)]).toEqual([[undefined, 1, 0], [105, 105], 1]);
    undo(r);
    expect([made(r), r.place('ogre')]).toEqual([[undefined, 0, 0], [105, 105]]);
  });

  it.each<[string, (table: ShareHarness, r: Rig) => void | Promise<void>, string[]]>([
    ['the table stops', (table) => table.share.stop(), []],
    ['its player leaves', (table) => table.share.playerLeft(ANA), [BEN]],
    ['the players see another scene', (table) => table.share.withdraw(), []],
    ['nothing else happens', () => undefined, [ANA, BEN]],
  ])('is written as the table stands then, where %s meanwhile', async (_what, meanwhile, drawers) => {
    const r = rig();
    const table = await shared(r);
    hand.take(r);
    for (const player of [ANA, BEN]) table.share.receive(player, { ...draw(1), scene: table.pages.of(player).last('scene')?.scene?.id });
    await table.settle();
    await meanwhile(table, r);
    expect(drawnBy(r)).toEqual([]);
    hand.drop(r);
    await table.advance(1);
    expect(drawnBy(r)).toEqual(drawers);
    expect(table.sent.filter(({ body }) => body.t === 'draw-refused')).toEqual([]);
  });
});

describe('what waits for a drag to end', () => {
  const hand = HANDS['the GM\'s hand']!;
  beforeEach(installPointerEvents);
  afterEach(endRigs);

  it('keeps one order with hit points, and nothing said later overtakes it, also between the drop and its turn', async () => {
    const r = rig();
    const page = phones(r);
    r.edit((draft) => { draft.objects.tokens.ogre!.resources = { [HP_RESOURCE.key]: { current: 9, max: 9 } }; });
    hand.take(r);
    page.send(ANA, draw(1));
    page.hurt(ANA, 'ogre', 7);
    page.hurt(ANA, 'ogre', 5);
    hand.drop(r);
    page.send(BEN, measure);
    expect(made(r)).toEqual([undefined, 0, 0]);
    await tick();
    expect(page.hp).toEqual([5, 5]);
    const hp = (): number | undefined => r.table.store.getState().objects.tokens.ogre?.resources?.[HP_RESOURCE.key]?.current;
    undo(r);
    expect([made(r), hp()]).toEqual([[undefined, 1, 0], 5]);
    undo(r);
    expect([made(r), hp()]).toEqual([[undefined, 1, 0], 9]);
  });

  it('is checked by what holds when its turn comes: a pause, the scene, who sits there', async () => {
    const r = rig();
    const page = phones(r);
    hand.take(r);
    page.send(BEN, follow);
    page.send(BEN, measure);
    page.send(ANA, draw(1));
    page.paused = true;
    page.scene = 'another';
    page.seated.delete(ANA);
    hand.drop(r);
    await tick();
    expect(made(r)).toEqual([undefined, 0, 0]);
    expect(page.told).toEqual([{ t: 'draw-refused', scene: SCENE, n: 1, reason: 'scene' }]);
  });

  it('keeps the points of a long drawing sent ahead, though the next one\'s come before it is written', async () => {
    const r = rig();
    const page = phones(r);
    hand.take(r);
    for (const n of [1, 2]) {
      page.send(ANA, { t: 'draw-points', n, from: 0, pts: [100, 100, 200, 100 * n] });
      page.send(ANA, { ...draw(n, 300), from: 2 });
    }
    hand.drop(r);
    await tick();
    expect(page.told).toEqual([]);
    expect(Object.values(r.table.store.getState().objects.drawings).map(({ points }) => points[0])).toEqual([{ x: 100, y: 100 }, { x: 100, y: 100 }]);
  });

  it('is so much of each player, and no older than their page waits; the rest is refused', async () => {
    const r = rig();
    const page = phones(r);
    hand.take(r);
    for (let n = 1; n <= MAX_WAITING_WRITES + 1; n += 1) page.send(ANA, draw(n));
    page.send(BEN, draw(1, 500));
    // The page is told of the one refused, and that none before it was dealt with
    expect([page.told, page.seen()]).toEqual([[{ t: 'draw-refused', scene: SCENE, n: MAX_WAITING_WRITES + 1, reason: 'busy' }], 0]);
    hand.drop(r);
    await tick();
    expect(drawnBy(r)).toEqual([...Array.from({ length: MAX_WAITING_WRITES }, () => ANA), BEN]);
    expect(page.seen()).toBe(MAX_WAITING_WRITES + 1);

    hand.take(r);
    page.send(ANA, draw(50));
    page.now += WRITE_WAIT_MS + 1;
    hand.drop(r);
    await tick();
    expect(page.told.at(-1)).toEqual({ t: 'draw-refused', scene: SCENE, n: 50, reason: 'busy' });
  });

  it('is written at the end of any gesture, one that changes nothing too', async () => {
    const r = rig();
    const page = phones(r);
    beginHistoryTransaction(r.table.store);
    page.send(ANA, draw(1));
    endHistoryTransaction(r.table.store);
    await tick();
    expect([made(r), steps(r)]).toEqual([[undefined, 1, 0], 1]);
  });
});
