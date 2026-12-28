// @vitest-environment jsdom
import type { App, WorkspaceLeaf } from 'obsidian';
import { afterEach, expect, it, vi } from 'vitest';
import type { ObservedStore, SceneState } from '../../../../src/app/online/gm/atlasView.ts';
import type { MapView } from '../../../../src/app/online/gm/mapView.ts';
import type { TabSource } from '../../../../src/app/online/gm/presentedScene.ts';
import { bindScene, type SceneBinding, type SceneBindingPorts } from '../../../../src/app/online/gm/sceneBinding.ts';
import type { SeatSource } from '../../../../src/app/online/gm/seatSource.ts';
import { inRestTurn } from '../../../../src/app/recovery/restTurn';
import type { ResourceDefinition } from '../../../../src/app/resources/resourceTypes';
import { beginHistoryTransaction, endHistoryTransaction, getHistoryStore, runHistoryTransaction, runUntracked } from '../../../../src/app/stores/history';
import { fakeCanvas, fakeTokens } from './fakeAtlasTab.ts';
import { ANA, STORE_FACTORY, type StoreFactory, type ViewAtlasStore } from './realStore.ts';
import { token } from './shareHarness.ts';

/*
 * A rest the GM takes while a player's hit point edit waits for somebody's drag, at an online table: the scene bound
 * as Atlas binds it (`bindScene`, its `PresentedStore` over the view's real store) and the rest asked as the
 * statblock pane asks it, by the open map views' own stores (`inRestTurn`).
 */

vi.mock('../../../../src/app/online/gm/gmMarks.ts', () => ({
  GmMarks: class {
    dispose(): void {}
  },
}));

// The companion's worker answers by a message after its own timer: later than a window timer set at the same moment.
vi.mock('../../../../src/app/online/gm/companionTimers.ts', async (original) => {
  const real = await original<typeof import('../../../../src/app/online/gm/companionTimers.ts')>();
  const worker = new real.WorkerTimers((fire) => ({ post: ({ id, ms }) => void setTimeout(() => setTimeout(() => fire(id), 0), ms ?? 0), terminate: () => undefined }));
  return { ...real, companionTimers: () => worker };
});

const views = vi.hoisted(() => ({ open: [] as unknown[] }));
vi.mock('../../../../src/app/services/collectionScenes', async (original) => ({ ...(await original<object>()), openMapViews: () => views.open }));

const { createViewAtlasStore } = (await import(/* @vite-ignore */ STORE_FACTORY)) as { createViewAtlasStore: StoreFactory };

const CAVE = 'Scenes/Cave.atlasmap';
const HP: ResourceDefinition = { key: 'hp', name: 'Hit Points', field: 'hp', direction: 'drains', color: '#cc3333', visibleToPlayers: true };
const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 20));
const app = { workspace: { on: () => ({}), offref: () => undefined }, metadataCache: { on: () => ({}), offref: () => undefined }, vault: { on: () => ({}), offref: () => undefined } } as unknown as App;

afterEach(() => {
  views.open = [];
});

const tabs: TabSource = {
  getState: () => ({ tabs: [{ id: 'cave', filePath: CAVE, displayName: 'Cave', isLoaded: true, isDirty: false }], activeTabId: 'cave' }),
  subscribe: () => () => undefined,
};

const seats: SeatSource = { onlinePlayers: () => [ANA], ownerOf: (tokenId) => (tokenId === 'ogre' ? ANA : undefined), claimOf: () => null };

interface Table {
  readonly store: ViewAtlasStore;
  /** Binds the shared view as Atlas does when the table starts or the GM shares it anew; the binding is live until stopped. */
  bind(): SceneBinding;
  hp(): number | undefined;
  /** Ana sets her ogre's hit points from her page; what became of it lands in `answers`. */
  edit(binding: SceneBinding, current: number): void;
  readonly answers: (number | null)[];
  /** The GM's rest heals the ogre to full, from the number it has by then, which it gives back. */
  rest(): Promise<number | undefined>;
  drag(): void;
  undo(): void;
}

function table(): Table {
  const store = createViewAtlasStore({}, `rest-behind-players-${Math.random()}`);
  store.getState().setPersistenceEnabled(false);
  runUntracked(store, () => store.setState((draft) => {
    draft.mapLoaded = true;
    (draft as unknown as SceneState).mapPath = CAVE;
    draft.objects.tokens = { ogre: token('ogre', { resources: { hp: { current: 7, max: 12 } } }), bear: token('bear', { x: 0 }) };
  }));
  getHistoryStore(store)?.getState().clear();
  views.open = [{ getStore: () => store }];
  const leaf = { view: { containerEl: document.body } } as unknown as WorkspaceLeaf;
  const renderer = fakeCanvas({ playerRollTokens: () => new Map(), getGridOptions: () => null, getTokenRenderer: () => fakeTokens({ collectionRules: () => ({ resources: () => [HP], conditions: () => [] }) }) });
  const stopped = new Set<SceneBinding>();
  const ports = {
    app, seats, send: () => undefined, sendLive: () => undefined, hurry: () => undefined, readImage: () => Promise.resolve(null),
    isLive: (binding: SceneBinding) => !stopped.has(binding), randomId: () => 'id', logRoll: () => undefined, nameOf: () => null,
    rollRequest: () => null, foundPin: () => null, pinsChanged: () => undefined,
  } satisfies SceneBindingPorts;
  const hp = (): number | undefined => store.getState().objects.tokens.ogre?.resources?.hp?.current;
  const answers: (number | null)[] = [];
  return {
    store, hp, answers,
    bind: () => {
      const binding = bindScene(ports, { leaf, view: {} as MapView, store: store as unknown as ObservedStore, renderer }, { leaf, tabs, tabId: 'cave', filePath: CAVE, name: 'Cave' });
      const stop = binding.stop;
      return { ...binding, stop: () => (stopped.add(binding), stop()) };
    },
    edit: (binding, current) => binding.resources.write({ kind: 'token', from: ANA, tokenId: 'ogre', key: 'hp', current }, (taken) => answers.push(taken)),
    rest: () => inRestTurn(app, () => {
      const before = hp();
      runHistoryTransaction(store, () => store.setState((draft) => {
        const ogre = draft.objects.tokens.ogre;
        if (ogre?.resources?.hp) ogre.resources.hp.current = 12;
      }));
      return Promise.resolve(before);
    }),
    drag: () => {
      beginHistoryTransaction(store);
      store.getState().moveToken('bear', 300, 0);
    },
    undo: () => getHistoryStore(store)?.getState().undo(),
  };
}

const bear = ({ store }: Table): number | undefined => store.getState().objects.tokens.bear?.x;

it('writes a player\'s edit made during a drag before the rest asked after it, each a step of its own', async () => {
  const t = table();
  const binding = t.bind();
  t.drag();
  t.edit(binding, 4);
  const taken = t.rest();
  await settled();
  expect(t.hp()).toBe(7);
  endHistoryTransaction(t.store);
  expect(await taken).toBe(4);
  expect([t.hp(), bear(t), t.answers]).toEqual([12, 300, [4]]);
  t.undo();
  expect(t.hp()).toBe(4);
  t.undo();
  expect([t.hp(), bear(t)]).toEqual([7, 300]);
  t.undo();
  expect(bear(t)).toBe(0);
});

it('writes a player\'s edit that waited for a drag before a rest asked the moment the drag closed', async () => {
  const t = table();
  const binding = t.bind();
  t.drag();
  t.edit(binding, 4);
  endHistoryTransaction(t.store);
  expect(await t.rest()).toBe(4);
  expect([t.hp(), t.answers]).toEqual([12, [4]]);
});

/** What `promise` gives within a moment, or that it hangs. */
const within = <T>(promise: Promise<T>): Promise<T | 'hangs'> => Promise.race([promise, settled().then(() => 'hangs' as const)]);

it('takes a rest that waits when the table ends once the drag closes, and drops the players\' edits that wait', async () => {
  const t = table();
  const binding = t.bind();
  t.drag();
  t.edit(binding, 4);
  const taken = t.rest();
  binding.stop();
  await settled();
  expect(t.hp()).toBe(7);
  endHistoryTransaction(t.store);
  expect(await within(taken)).toBe(7);
  expect([t.hp(), t.answers]).toEqual([12, [null]]);
  t.undo();
  expect([t.hp(), bear(t)]).toEqual([7, 300]);
});

it.each([['during a drag', true], ['with nobody dragging', false]])('takes a rest on the map after the table ended, %s', async (_when, dragging) => {
  const t = table();
  const binding = t.bind();
  t.drag();
  const first = t.rest();
  binding.stop();
  endHistoryTransaction(t.store);
  if (dragging) t.drag();
  const second = t.rest();
  if (dragging) {
    await settled();
    endHistoryTransaction(t.store);
  }
  expect(await within(first)).not.toBe('hangs');
  expect(await within(second)).not.toBe('hangs');
  expect(t.hp()).toBe(12);
});

it('keeps the queue of a binding made anew while the one before it ends', async () => {
  const t = table();
  const before = t.bind();
  const binding = t.bind();
  before.stop();
  t.drag();
  t.edit(binding, 4);
  const taken = t.rest();
  await settled();
  endHistoryTransaction(t.store);
  expect(await within(taken)).toBe(4);
  expect(t.hp()).toBe(12);
});
