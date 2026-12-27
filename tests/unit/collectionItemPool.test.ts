// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TFile } from 'obsidian';
import { holdCollectionItems, POOL_GRACE_MS, readCollectionItems, releaseCollectionItemPool } from '../../src/app/loot/CollectionItemPool';
import type { LootQuerySnapshot } from '../../src/app/loot/lootItem';
import { fakeQueries as queries } from '../mocks/fakeLootQueries';
import { createInMemoryApp } from '../mocks/inMemoryVault';

vi.mock('../../src/app/loot/lootQueryView', () => import('../mocks/fakeLootQueries'));

const BASE_PATH = 'Loot/Items.base';
const BASE_YAML = `views:
  - name: All
    order: [file.name, price]
  - name: Weapons
    filters:
      and: [type == "weapon"]
    order: [file.name, damage]
`;

const snap = (name: string, price: string): LootQuerySnapshot => ({
  entries: [{ path: `Items/${name}.md`, name, values: { 'note.price': price } }],
  order: ['file.name', 'note.price'],
  displayNames: {},
});

beforeEach(() => {
  queries.reset();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('CollectionItemPool', () => {
  it('shares one combined query across two panels and only pauses when every list is closed', async () => {
    const { app } = createInMemoryApp({ files: { [BASE_PATH]: BASE_YAML } });

    const releaseWarm = holdCollectionItems(app, [BASE_PATH], [], false);
    await vi.waitFor(() => expect(queries.started).toHaveLength(1));
    expect(queries.started[0]?.active).toBe(false);

    queries.started[0]!.listener.onSnapshot(snap('Sword', '10'));
    const [bases, , loaded] = readCollectionItems(app, [BASE_PATH], []);
    expect(loaded).toBe(true);
    expect(bases.flatMap((base) => base.views.flatMap((view) => view.items.map((item) => item.name)))).toEqual(['Sword']);

    const notifyA = vi.fn();
    const notifyB = vi.fn();
    const releaseA = holdCollectionItems(app, [BASE_PATH], [], true, notifyA);
    const releaseB = holdCollectionItems(app, [BASE_PATH], [], true, notifyB);
    expect(queries.started).toHaveLength(1);
    expect(queries.started[0]?.active).toBe(true);

    // Closing panel A keeps the query active for panel B.
    releaseA();
    expect(queries.started[0]?.active).toBe(true);

    // Closing panel B returns the query to idle mode while panel A's warm hold keeps it alive.
    releaseB();
    expect(queries.started[0]?.active).toBe(false);
    expect(queries.started[0]?.stopped).toBe(false);

    releaseWarm();
    releaseCollectionItemPool(app);
  });

  it('keeps queries alive during the grace window and releases them after it expires or on plugin unload', async () => {
    vi.useFakeTimers();
    const { app } = createInMemoryApp({ files: { [BASE_PATH]: BASE_YAML } });

    const release = holdCollectionItems(app, [BASE_PATH], [], true);
    await vi.waitFor(() => expect(queries.started).toHaveLength(1));
    release();

    vi.advanceTimersByTime(POOL_GRACE_MS - 1);
    expect(queries.started[0]?.stopped).toBe(false);

    vi.advanceTimersByTime(1);
    expect(queries.started[0]?.stopped).toBe(true);

    // Plugin unload stops active queries immediately without waiting for the grace window.
    const releaseAgain = holdCollectionItems(app, [BASE_PATH], [], true);
    await vi.waitFor(() => expect(queries.started).toHaveLength(2));
    releaseCollectionItemPool(app);
    expect(queries.started[1]?.stopped).toBe(true);
    releaseAgain();
  });

  it('reloads a base edited while closed, both after debounce and immediately if opened before debounce expires', async () => {
    vi.useFakeTimers();
    const { app, files, emit } = createInMemoryApp({ files: { [BASE_PATH]: BASE_YAML } });

    const releaseWarm = holdCollectionItems(app, [BASE_PATH], [], false);
    await vi.waitFor(() => expect(queries.started).toHaveLength(1));
    queries.started[0]!.listener.onSnapshot(snap('Sword', '10'));

    // Edit the base file while the list is closed, then open immediately before the 300 ms debounce fires.
    files.set(BASE_PATH, 'views:\n  - name: Potions\n');
    emit('modify', new TFile(BASE_PATH));
    expect(readCollectionItems(app, [BASE_PATH], [])[2]).toBe(false);

    const notify = vi.fn();
    const releaseOpen = holdCollectionItems(app, [BASE_PATH], [], true, notify);
    await vi.waitFor(() => expect(queries.started).toHaveLength(2));
    expect(queries.started[0]?.stopped).toBe(true);
    queries.started[1]!.listener.onSnapshot(snap('Elixir', '25'));
    expect(readCollectionItems(app, [BASE_PATH], [])[0].flatMap((base) => base.views.flatMap((view) => view.items.map((item) => item.name)))).toEqual(['Elixir']);
    expect(notify).toHaveBeenCalled();

    releaseOpen();
    releaseWarm();
    releaseCollectionItemPool(app);
  });
});
