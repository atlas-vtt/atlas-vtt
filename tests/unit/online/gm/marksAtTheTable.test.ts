import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlayMode } from '../../../../src/app/stores/tableControlsStore';
import { tableControlsStore } from '../../../../src/app/stores/tableControlsStore';
import type { SceneState } from '../../../../src/app/online/gm/atlasView.ts';
import { BookShelf } from '../../../../src/app/online/gm/book/BookShelf.ts';
import type { GmMarkSource } from '../../../../src/app/online/gm/MarkShare.ts';
import { OnlineControl } from '../../../../src/app/online/gm/OnlineControl.ts';
import { BATCH_MS, BULK_BUFFERED, MAX_BUFFERED } from '../../../../src/app/online/gm/sendQueue.ts';
import { MARKS_INTERVAL_MS, type MarksMessage } from '../../../../src/app/online/protocol/index.ts';
import type { WallSegment } from '../../../../src/app/types/wallTypes';
import { fakeAtlasTab } from './fakeAtlasTab.ts';
import { FakeRelay } from './fakeRelay.ts';
import { boundOwnership, fakeCampaigns } from './fakeSeats.ts';
import { app, atlasTab, png, present, storedAccount, workspace } from './fakeTable.ts';
import { GENERIC_SOURCE } from './gmLighting.ts';
import { ALL, NONE, ON_GOBLIN, toldOfGoblin } from './goblinMarks.ts';
import { ANA, BEN, cave, MAP, marksOf } from './hiddenLightTable.ts';
import { advanceSettled as advance } from './settled.ts';
import { GRID_SIZE } from './shareHarness.ts';

const gm = vi.hoisted(() => ({ marks: null as unknown }));
vi.mock('../../../../src/app/online/gm/gmMarks.ts', () => ({
  GmMarks: class {
    source(): GmMarkSource | null {
      return gm.marks as GmMarkSource | null;
    }
    showPlayers(): void {}
    showPlayerDrags(): void {}
    showPlayerCursors(): void {}
    showPlayerStrokes(): void {}
    dispose(): void {}
  },
}));
vi.mock('../../../../src/app/online/gm/atlasLighting.ts', async (original) => ({ ...(await original<typeof import('../../../../src/app/online/gm/atlasLighting.ts')>()), accentColour: () => '#112233' }));

/*
 * The marks on a goblin only Ana sees, at a whole running table: the real `OnlineTable` and shares, and what they send
 * through the real `SendQueue`. Ben stands behind a wall. Asked is what his page ends with and everything that came to
 * it on the way: a page that holds a mark for a moment has been told where the goblin is.
 */

const ana = { id: ANA, name: 'Ana' };
const ben = { id: BEN, name: 'Ben' };
/** Less than the marks' interval: what the GM would send next is still waiting. */
const SOON = 20;
const ROUND = 1_000;
const WALL = { id: 'wall', kind: 'wall', type: 'solid', p1: { x: 0, y: 1400 }, p2: { x: 3000, y: 1400 } } as WallSegment;
const PICTURE = png(MAP.width, MAP.height);

/** The cave of `hiddenLightTable` in daylight, Ben behind the wall from Ana and the goblin. */
function walled(): SceneState {
  return { ...cave({ lurker: {}, ambient: 1, ben: { x: 1500, y: 2000 }, walls: { wall: WALL } }), background: 'maps/cave.png' };
}

/** The same with a floor above, on which Ben stands. */
function benUpstairs(): SceneState {
  const state = walled();
  const tokens = { ...state.objects.tokens, ben: { ...state.objects.tokens['ben']!, level: 'upper' } };
  return {
    ...state, objects: { ...state.objects, tokens }, viewedLevel: 'ground',
    levels: [{ id: 'ground', name: 'Ground', elevation: { bottom: 0, top: 10 }, background: 'maps/cave.png' }, { id: 'upper', name: 'Upper', elevation: { bottom: 10, top: 20 }, background: 'maps/upper.png' }],
  };
}

const downstairs = (state: SceneState): SceneState => ({ ...state, objects: { ...state.objects, tokens: { ...state.objects.tokens, ben: { ...state.objects.tokens['ben']!, level: 'ground' } } } });

interface Table {
  readonly relay: FakeRelay;
  set(state: SceneState): void;
  /** Ana points at the map: everyone is told, so the marks have just gone out. */
  point(): Promise<void>;
  marks(player: string): MarksMessage[];
  stop(): void;
}

/** A running table at `state`, welcomed with `players`. */
async function table(state: SceneState, players: readonly { readonly id: string; readonly name: string }[]): Promise<Table> {
  workspace.files = new Map([['maps/cave.png', PICTURE], ['maps/upper.png', png(8, 8)]]);
  const tab = atlasTab(state);
  tab.view.renderer = fakeAtlasTab({ state: () => tab.store.getState(), source: GENERIC_SOURCE, bounds: MAP, grid: () => ({ size: GRID_SIZE }) }).renderer;
  gm.marks = marksOf(ON_GOBLIN, () => tab.store.getState());
  workspace.leaves = [tab.leaf];
  present(tab);
  const seats = { owners: { ana: ANA, ben: BEN }, playerTokens: {} };
  const relay = new FakeRelay();
  const online = new OnlineControl(app, boundOwnership([ana, ben], seats), fakeCampaigns([ana, ben], seats), undefined, storedAccount(), undefined, new BookShelf(), relay.open);
  void online.resume({ code: 'a'.repeat(26), secret: 's'.repeat(43), maxPlayers: 12, campaignId: 'c1', mapPath: state.mapPath ?? '', gate: { code: '483912', requireCode: false, askToJoin: false } });
  await advance(0);
  relay.outbox.welcome(players, { batch: true });
  await advance(ROUND);
  return {
    relay,
    set: (next) => tab.store.set(next),
    point: async () => {
      relay.outbox.from(ANA, { t: 'laser', scene: String(relay.pages.of(ANA).scene?.id), color: '#66ffa9', size: 16, at: [100, 100], pts: [100, 100, 110, 100], on: true });
      await advance(SOON);
    },
    marks: (player) => relay.pages.of(player).all('marks'),
    stop: () => online.stop(),
  };
}

const sharedVision = (on: boolean): void => tableControlsStore.setState({ playMode: (on ? 'remote' : 'table') as PlayMode });

/** What each of these messages tells of the goblin, one kind once. */
const told = (messages: readonly MarksMessage[]): (typeof ALL)[] => [...new Set(messages.map((message) => JSON.stringify(toldOfGoblin(message))))].map((text) => JSON.parse(text) as typeof ALL);
const pointing = (message: MarksMessage | undefined): string[] => message?.lasers.map(({ who }) => who) ?? [];

describe('marks on a creature one player sees, at a running table', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] });
    vi.stubGlobal('window', globalThis);
    sharedVision(false);
  });

  afterEach(async () => {
    await advance(0);
    sharedVision(false);
    workspace.leaves = [];
    workspace.presented = null;
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('never reach a player who joins, not even while only one player was told any', async () => {
    const t = await table(walled(), [ana]);
    expect(toldOfGoblin(t.marks(ANA).at(-1))).toEqual(ALL);
    await t.point();
    t.relay.outbox.join(ben);
    await advance(BATCH_MS);
    expect(pointing(t.marks(BEN).at(-1))).toEqual([ANA]);
    await advance(MARKS_INTERVAL_MS);
    expect(t.marks(BEN)).toHaveLength(1);
    await advance(ROUND);
    expect(told(t.marks(BEN))).toEqual([NONE]);
    expect(toldOfGoblin(t.marks(ANA).at(-1))).toEqual(ALL);
    t.stop();
  });

  it('never reach a player who is there when the GM comes back to the table', async () => {
    const t = await table(walled(), [ana]);
    await t.point();
    t.relay.outbox.close(1006);
    t.relay.outbox.welcome([ana, ben], { batch: true });
    await advance(ROUND);
    expect(told(t.marks(BEN)).filter((each) => each.kept > 0 || each.live || each.rings > 0)).toEqual([]);
    expect(toldOfGoblin(t.marks(ANA).at(-1))).toEqual(ALL);
    t.stop();
  });

  it('go from a player whose Shared vision ended while the GM was away', async () => {
    sharedVision(true);
    const t = await table(walled(), [ana, ben]);
    expect(toldOfGoblin(t.marks(BEN).at(-1))).toEqual(ALL);
    t.relay.outbox.close(1006);
    sharedVision(false);
    await advance(ROUND);
    const before = t.marks(BEN).length;
    t.relay.outbox.welcome([ana, ben], { batch: true });
    await advance(ROUND);
    expect(told(t.marks(BEN).slice(before))).toEqual([NONE]);
    expect(toldOfGoblin(t.marks(ANA).at(-1))).toEqual(ALL);
    t.stop();
  });

  it('come with Shared vision and go with it, and a map that shows again just then is told none', async () => {
    const t = await table(walled(), [ana, ben]);
    expect(told(t.marks(BEN)).filter((each) => each.kept > 0)).toEqual([]);
    sharedVision(true);
    await advance(ROUND);
    expect(toldOfGoblin(t.marks(BEN).at(-1))).toEqual(ALL);
    t.relay.outbox.from(BEN, { t: 'book-cover', covered: true });
    await t.point();
    const before = t.marks(BEN).length;
    sharedVision(false);
    t.relay.outbox.from(BEN, { t: 'book-cover', covered: false });
    await advance(ROUND);
    expect(told(t.marks(BEN).slice(before))).toEqual([NONE]);
    expect(toldOfGoblin(t.marks(ANA).at(-1))).toEqual(ALL);
    t.stop();
  });

  it('never reach a player who comes to the floor by the stairs, whichever way they go again', async () => {
    const upstairs = benUpstairs();
    const t = await table(upstairs, [ana, ben]);
    for (const state of [downstairs(upstairs), upstairs, downstairs(upstairs)]) {
      await t.point();
      t.set(state);
      await advance(SOON);
    }
    const scene = t.relay.pages.of(BEN).scene?.id;
    expect(scene).toBe(t.relay.pages.of(ANA).scene?.id);
    expect(t.marks(BEN).at(-1)?.scene).toBe(scene);
    expect(pointing(t.marks(BEN).at(-1))).toEqual([ANA]);
    await advance(2 * ROUND);
    expect(told(t.marks(BEN)).filter((each) => each.kept > 0 || each.live || each.rings > 0)).toEqual([]);
    expect(pointing(t.marks(BEN).at(-1))).toEqual([]);
    t.stop();
  });

  it('leave a page on a slow line with the newest marks, whatever waited beside them', async () => {
    const t = await table(walled(), [ana]);
    await t.point();
    // The uplink holds all but live messages back.
    t.relay.outbox.socket.bufferedAmount = BULK_BUFFERED + 1;
    t.relay.outbox.join(ben);
    await advance(2 * ROUND);
    t.relay.outbox.socket.bufferedAmount = 0;
    await advance(ROUND);
    expect(t.relay.pages.of(BEN).scene?.id).toBeDefined();
    expect(pointing(t.marks(ANA).at(-1))).toEqual([]);
    expect(pointing(t.marks(BEN).at(-1))).toEqual([]);
    t.stop();
  });

  it('that wait on a stuck line for everyone never reach one who joins once each sees their own, and reach who was there', async () => {
    sharedVision(true);
    const t = await table(walled(), [ana]);
    const before = t.marks(ANA).length;
    t.relay.outbox.socket.bufferedAmount = MAX_BUFFERED + 1;
    await t.point();
    await advance(ROUND);
    sharedVision(false);
    t.relay.outbox.join(ben);
    await advance(BATCH_MS);
    t.relay.outbox.socket.bufferedAmount = 0;
    await advance(ROUND);
    expect(t.marks(BEN).length).toBeGreaterThan(0);
    expect(told(t.marks(BEN))).toEqual([NONE]);
    expect(told(t.marks(ANA).slice(before))).toEqual([ALL]);
    t.stop();
  });

  it('of a page go when another takes its seat, also the measurement it was drawing', async () => {
    const t = await table(walled(), [ana, ben]);
    t.relay.outbox.from(ANA, { t: 'measure', scene: String(t.relay.pages.of(ANA).scene?.id), color: '#66ffa9', live: { shape: 'line', a: [100, 100], b: [300, 100] }, kept: [] });
    await advance(ROUND);
    const measured = (): string[] => (t.marks(BEN).at(-1)?.measures ?? []).filter(({ live }) => live !== null).map(({ who }) => who);
    expect(measured()).toEqual([ANA]);
    t.relay.outbox.join(ana);
    await advance(ROUND);
    expect(measured()).toEqual([]);
    t.stop();
  });

  it('reach a page that takes the seat of one whose book covered its map', async () => {
    const t = await table(walled(), [ana, ben]);
    t.relay.outbox.from(ANA, { t: 'book-cover', covered: true });
    const before = t.marks(ANA).length;
    t.relay.outbox.join(ana);
    await advance(ROUND);
    expect(told(t.marks(ANA).slice(before))).toEqual([ALL]);
    await t.point();
    await advance(BATCH_MS);
    expect(pointing(t.marks(ANA).at(-1))).toEqual([ANA]);
    t.stop();
  });
});
