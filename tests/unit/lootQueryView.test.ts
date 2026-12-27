// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, MarkdownRenderer, type Plugin } from 'obsidian';
import { LOOT_QUERY_VIEW } from '../../src/app/loot/lootBaseQuery';
import {
  LOOT_VIEW_GRACE_MS,
  LootBaseQuery,
  lootBasesAvailable,
  registerLootQueryView,
  type LootQueryListener,
} from '../../src/app/loot/lootQueryView';

/** The parts of Obsidian's `BasesView` the loot view reads, set on it by the tests. */
interface ViewData {
  data: { data: unknown[] };
  allProperties: string[];
  config: { getOrder: () => string[]; getDisplayName: (id: string) => string };
  onDataUpdated: () => void;
}

type Factory = (controller: unknown, containerEl: HTMLElement) => ViewData;

let factory: Factory | undefined;
/** Whether Obsidian's Bases core plugin takes registrations, as `Plugin.registerBasesView` checks. */
let basesEnabled = true;
const registerBasesView = vi.fn((_id: string, registration: { factory: Factory }) => {
  if (!basesEnabled) return false;
  factory = registration.factory;
  return true;
});

/** Makes Obsidian's view for each rendered code block, as Bases does while it is on. */
function basesOn(): ViewData[] {
  const views: ViewData[] = [];
  vi.spyOn(MarkdownRenderer, 'render').mockImplementation((_app, _markdown, el) => {
    if (factory) views.push(factory({}, el.createDiv()));
    return Promise.resolve();
  });
  return views;
}

/** Leaves the code block as plain code, as Obsidian does without Bases. */
function basesOff(): void {
  vi.spyOn(MarkdownRenderer, 'render').mockResolvedValue();
}

function entry(path: string, values: Record<string, string | null>): unknown {
  return {
    file: { path, basename: path.split('/').pop()?.replace(/\.md$/, '') },
    getValue: (id: string) => {
      const value = values[id];
      return value === undefined ? null : { toString: () => String(value) };
    },
  };
}

function listener(): LootQueryListener & { onSnapshot: ReturnType<typeof vi.fn>; onUnavailable: ReturnType<typeof vi.fn>; onUnreadable: ReturnType<typeof vi.fn> } {
  return { onSnapshot: vi.fn(), onUnavailable: vi.fn(), onUnreadable: vi.fn() };
}

/** A row whose `tags` Obsidian answers with `tags()` (which may throw); its price reads as any row's. */
function tagged(name: string, tags: () => unknown): unknown {
  return {
    file: { path: `Items/${name}.md`, basename: name },
    getValue: (id: string) => (id === 'note.tags' ? tags() : id === 'note.price' ? { toString: () => '5' } : null),
  };
}

const CONFIG = { views: [{ type: LOOT_QUERY_VIEW, name: 'Armor' }] };

beforeEach(() => {
  basesEnabled = true;
  registerBasesView.mockClear();
  registerLootQueryView({ registerBasesView } as unknown as Plugin);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe('registerLootQueryView', () => {
  it('registers Atlas’s view type with Bases', () => {
    expect(registerBasesView).toHaveBeenCalledWith(LOOT_QUERY_VIEW, expect.objectContaining({ name: 'Atlas loot' }));
    expect(lootBasesAvailable()).toBe(true);
  });

  it('registers once Bases has come on, when Obsidian started Atlas before it', () => {
    basesEnabled = false;
    registerLootQueryView({ registerBasesView } as unknown as Plugin);
    expect(lootBasesAvailable()).toBe(false);

    basesEnabled = true;
    expect(lootBasesAvailable()).toBe(true);

    // Registered for good: it is not registered a second time.
    registerBasesView.mockClear();
    expect(lootBasesAvailable()).toBe(true);
    expect(registerBasesView).not.toHaveBeenCalled();
  });

  it('explains itself in a base someone opens on their own', () => {
    const containerEl = document.body.createDiv();
    const view = factory?.({}, containerEl);
    expect(containerEl.textContent).toContain('Atlas reads this view for its loot roller');
    expect(() => view?.onDataUpdated()).not.toThrow();
  });
});

/** An app whose workspace is in this document, the main window's. */
function appWithWorkspace(): App {
  return Object.assign(new App(), { workspace: { containerEl: document.body } });
}

describe('LootBaseQuery', () => {
  it('renders the base config off screen with Atlas’s view type', async () => {
    const render = vi.spyOn(MarkdownRenderer, 'render').mockResolvedValue();
    await new LootBaseQuery(appWithWorkspace(), CONFIG, 'Items.base', listener()).start();

    const [, markdown, host, sourcePath] = render.mock.calls[0] ?? [];
    expect(markdown).toMatch(/^```base\n[\s\S]*type: atlas-loot[\s\S]*```$/);
    expect(host?.classList.contains('atlas-loot-query-host')).toBe(true);
    expect(sourcePath).toBe('Items.base');
  });

  it('passes on every result of its view, with its columns and the properties the roller reads by name', async () => {
    const views = basesOn();
    const events = listener();
    await new LootBaseQuery(appWithWorkspace(), CONFIG, 'Items.base', events).start();
    const view = views[0];
    if (!view) throw new Error('no view');

    view.config = { getOrder: () => ['file.name', 'note.price'], getDisplayName: (id) => (id === 'note.price' ? 'Price' : id) };
    view.allProperties = ['note.price', 'note.rarity', 'note.weight', 'note.type'];
    view.data = { data: [entry('Items/Plate.md', { 'file.name': 'Plate', 'note.price': '300', 'note.rarity': 'Rare', 'note.weight': '40', 'note.type': null })] };
    view.onDataUpdated();

    expect(events.onSnapshot).toHaveBeenCalledWith({
      entries: [{ path: 'Items/Plate.md', name: 'Plate', values: { 'file.name': 'Plate', 'note.price': '300', 'note.rarity': 'Rare' } }],
      order: ['file.name', 'note.price'],
      displayNames: { 'file.name': 'file.name', 'note.price': 'Price', 'note.rarity': 'note.rarity', 'note.type': 'note.type' },
    });
  });

  it('reads every row of a view in which one note\'s tags are no list of words, without the value it cannot read', async () => {
    const views = basesOn();
    const events = listener();
    await new LootBaseQuery(appWithWorkspace(), CONFIG, 'Items.base', events).start();
    const view = views[0];
    if (!view) throw new Error('no view');
    const fail = (): never => { throw new TypeError('tags.map is not a function'); };

    view.config = { getOrder: () => ['file.name', 'note.tags', 'note.price'], getDisplayName: (id) => id };
    view.data = { data: [
      tagged('Rope', () => ({ toString: () => 'gear, adventuring' })),
      // A template note that slipped through the filters: tags that are a text, a number, nested lists, nothing
      tagged('A text', () => 'loose'),
      tagged('A number', () => ({ toString: () => 7 })),
      tagged('Nested lists', () => ({ toString: fail })),
      tagged('Nothing', () => null),
      tagged('Unreadable', fail),
      tagged('Torch', () => ({ toString: () => 'gear' })),
    ] };
    expect(() => view.onDataUpdated()).not.toThrow();

    const rows = (events.onSnapshot.mock.calls[0]?.[0] as { entries: { name: string; values: Record<string, string> }[] } | undefined)?.entries ?? [];
    expect(rows.map((row) => [row.name, row.values['note.tags'], row.values['note.price']])).toEqual([
      ['Rope', 'gear, adventuring', '5'],
      ['A text', 'loose', '5'],
      ['A number', undefined, '5'],
      ['Nested lists', undefined, '5'],
      ['Nothing', undefined, '5'],
      ['Unreadable', undefined, '5'],
      ['Torch', 'gear', '5'],
    ]);
    expect(events.onUnreadable).not.toHaveBeenCalled();
  });

  it('leaves out a row that names no note and keeps the others', async () => {
    const views = basesOn();
    const events = listener();
    await new LootBaseQuery(appWithWorkspace(), CONFIG, 'Items.base', events).start();
    const view = views[0];
    if (!view) throw new Error('no view');

    view.config = { getOrder: () => ['note.price'], getDisplayName: (id) => id };
    view.data = { data: [null, { file: null, getValue: () => null }, entry('Items/Plate.md', { 'note.price': '300' })] };
    view.onDataUpdated();

    expect(events.onSnapshot).toHaveBeenCalledWith(expect.objectContaining({ entries: [{ path: 'Items/Plate.md', name: 'Plate', values: { 'note.price': '300' } }] }));
  });

  it('says so when the results of a view cannot be read at all, instead of staying silent', async () => {
    const views = basesOn();
    const events = listener();
    await new LootBaseQuery(appWithWorkspace(), CONFIG, 'Items.base', events).start();
    const view = views[0];
    if (!view) throw new Error('no view');

    view.config = { getOrder: () => { throw new Error('no order'); }, getDisplayName: (id) => id };
    expect(() => view.onDataUpdated()).not.toThrow();

    expect(events.onSnapshot).not.toHaveBeenCalled();
    expect(events.onUnreadable).toHaveBeenCalledOnce();
  });

  it('reports an unavailable view when Obsidian makes none', async () => {
    vi.useFakeTimers();
    basesOff();
    const events = listener();
    await new LootBaseQuery(appWithWorkspace(), CONFIG, 'Items.base', events).start();

    vi.advanceTimersByTime(LOOT_VIEW_GRACE_MS - 1);
    expect(events.onUnavailable).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(events.onUnavailable).toHaveBeenCalledOnce();
  });

  it('does not report a view Obsidian made', async () => {
    vi.useFakeTimers();
    basesOn();
    const events = listener();
    await new LootBaseQuery(appWithWorkspace(), CONFIG, 'Items.base', events).start();

    vi.advanceTimersByTime(LOOT_VIEW_GRACE_MS);
    expect(events.onUnavailable).not.toHaveBeenCalled();
  });

  it('removes its host and stops listening when stopped', async () => {
    vi.useFakeTimers();
    const views = basesOn();
    const events = listener();
    const query = new LootBaseQuery(appWithWorkspace(), CONFIG, 'Items.base', events);
    await query.start();
    query.stop();

    expect(document.querySelector('.atlas-loot-query-host')).toBeNull();
    vi.advanceTimersByTime(LOOT_VIEW_GRACE_MS);
    expect(events.onUnavailable).not.toHaveBeenCalled();

    // A view made for the removed host no longer finds the query.
    const orphan = factory?.({}, document.body.createDiv());
    orphan?.onDataUpdated();
    expect(events.onSnapshot).not.toHaveBeenCalled();
    expect(views).toHaveLength(1);
  });

  it('gives up its grace timer when stopped before Obsidian answered', async () => {
    vi.useFakeTimers();
    basesOff();
    const events = listener();
    const query = new LootBaseQuery(appWithWorkspace(), CONFIG, 'Items.base', events);
    await query.start();
    query.stop();

    vi.advanceTimersByTime(LOOT_VIEW_GRACE_MS);
    expect(events.onUnavailable).not.toHaveBeenCalled();
  });

  it('defers snapshot extraction while paused after the first read and flushes synchronously on resume', async () => {
    const views = basesOn();
    const events = listener();
    const query = new LootBaseQuery(appWithWorkspace(), CONFIG, 'Items.base', events);
    query.setActive(false);
    await query.start();
    const view = views[0];
    if (!view) throw new Error('no view');

    view.config = { getOrder: () => ['file.name', 'note.price'], getDisplayName: (id) => id };
    view.allProperties = ['note.price'];
    view.data = { data: [entry('Items/Plate.md', { 'note.price': '300' })] };

    // First update always runs so a pre-warmed query populates its initial items.
    view.onDataUpdated();
    expect(events.onSnapshot).toHaveBeenCalledTimes(1);

    // Later updates while paused skip snapshot extraction until resumed.
    const getValue = vi.fn(() => ({ toString: () => '450' }));
    view.data = { data: [{ file: { path: 'Items/Plate.md', basename: 'Plate' }, getValue }] };
    view.onDataUpdated();
    expect(events.onSnapshot).toHaveBeenCalledTimes(1);
    expect(getValue).not.toHaveBeenCalled();

    // Resuming flushes the deferred update synchronously, and a second resume does nothing.
    query.setActive(true);
    expect(events.onSnapshot).toHaveBeenCalledTimes(2);
    expect(events.onSnapshot).toHaveBeenLastCalledWith(expect.objectContaining({
      entries: [{ path: 'Items/Plate.md', name: 'Plate', values: { 'file.name': '450', 'note.price': '450' } }],
    }));
    query.setActive(true);
    expect(events.onSnapshot).toHaveBeenCalledTimes(2);
  });
});
