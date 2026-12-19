// @vitest-environment jsdom
import type { App } from 'obsidian';
import { describe, expect, it } from 'vitest';
import { AtlasWatch } from '../../src/atlas/atlas';
import { atlasStandIn } from '../support/atlasApi';

/** Obsidian whose plugin registry holds `plugin` as Atlas VTT (`undefined`: not there), and Atlas's announcements to make. */
function obsidianWith(plugin: { api?: unknown } | undefined): { app: App; registry: { plugins: Record<string, unknown> }; fire: (name: string, data?: unknown) => void } {
  const listeners = new Map<string, Set<(data?: unknown) => void>>();
  const registry = { plugins: plugin ? { 'atlas-vtt': plugin } : {} as Record<string, unknown> };
  const app = {
    plugins: registry,
    workspace: {
      on: (name: string, listener: (data?: unknown) => void) => {
        listeners.set(name, (listeners.get(name) ?? new Set()).add(listener));
        return listener;
      },
      offref: () => undefined,
    },
  } as unknown as App;
  return { app, registry, fire: (name, data) => listeners.get(name)?.forEach((listener) => listener(data)) };
}

/** A watch over `app` and how often it said Atlas changed. */
function watching(app: App): { watch: AtlasWatch; changes: () => number } {
  const watch = new AtlasWatch(app);
  let changes = 0;
  watch.subscribe(() => { changes += 1; });
  watch.start();
  return { watch, changes: () => changes };
}

describe('Atlas as the importer follows it', () => {
  it('takes no API announced by an Atlas that unloaded already, whose every call says so, and is not drawn into announcing it again', async () => {
    const dead = atlasStandIn();
    dead.unload();
    await expect(dead.api.books.upsert({ id: 'a', name: 'A', collectionId: null, coverPath: null, pdfPath: null })).rejects.toThrow('Atlas VTT has unloaded.');
    // Atlas went before its layout was ready: its plugin no longer hands out an API, its announcement still came.
    const { app, fire } = obsidianWith({});
    const { watch, changes } = watching(app);
    fire('atlas-vtt:api-ready', dead.api);
    fire('atlas-vtt:api-ready', dead.api);
    expect([watch.getSnapshot(), changes(), watch.absence()]).toEqual([null, 0, 'older']);
  });

  it('takes the API Atlas hands out now when it announces one, once', () => {
    const live = atlasStandIn();
    const { app, registry, fire } = obsidianWith({});
    const { watch, changes } = watching(app);
    registry.plugins['atlas-vtt'] = { api: live.api };
    fire('atlas-vtt:api-ready', live.api);
    fire('atlas-vtt:api-ready', live.api);
    expect([watch.getSnapshot()?.books !== null, changes()]).toEqual([true, 1]);
  });

  it('lets go of the API when Atlas unloads, and takes no dead one announced after', () => {
    const live = atlasStandIn();
    const plugin: { api?: unknown } = { api: live.api };
    const { app, fire } = obsidianWith(plugin);
    const { watch, changes } = watching(app);
    expect([watch.getSnapshot() !== null, changes()]).toEqual([true, 1]);
    live.unload();
    delete plugin.api;
    fire('atlas-vtt:api-unload', live.api);
    fire('atlas-vtt:api-ready', live.api);
    expect([watch.getSnapshot(), changes()]).toEqual([null, 2]);
  });
});
