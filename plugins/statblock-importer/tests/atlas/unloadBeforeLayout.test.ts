// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { App } from 'obsidian';

vi.mock('../../src/worker/inlinedWasm', () => ({ mupdfWasmBytes: () => new Uint8Array() }));
vi.mock('../../src/scan/ocr/inlinedOcrPayload', () => ({ inlinedOcrPayload: async () => null }));
// Obsidian's own, which Books' start uses.
HTMLElement.prototype.toggleClass ??= function (this: HTMLElement, classes: string | string[], value: boolean): void {
  for (const name of [classes].flat()) this.classList.toggle(name, value);
};
vi.stubGlobal('activeDocument', document);
const { default: AtlasBooks } = await import('../../main');

describe('Books unloaded before the layout is ready', () => {
  it('neither signs in to Atlas nor keeps listening for it', async () => {
    const readyCbs: Array<() => void> = [];
    const workspaceListeners = new Map<string, Set<(...args: unknown[]) => void>>();
    const signInCalls: unknown[] = [];

    const app = new App();
    Reflect.set(app, 'vault', {
      configDir: '.obsidian',
      adapter: { exists: async () => false, read: async () => '', write: async () => undefined, list: async () => ({ files: [], folders: [] }) },
      on: () => ({}),
      offref: () => undefined,
      getAbstractFileByPath: () => null,
      getFileByPath: () => null,
      getFiles: () => [],
    });
    Reflect.set(app, 'workspace', {
      rootSplit: { win: window },
      onLayoutReady: (cb: () => void) => { readyCbs.push(cb); },
      on: (name: string, cb: (...args: unknown[]) => void) => {
        const set = workspaceListeners.get(name) ?? new Set();
        set.add(cb);
        workspaceListeners.set(name, set);
        return { name, cb };
      },
      offref: (ref: { name: string; cb: (...args: unknown[]) => void }) => {
        workspaceListeners.get(ref.name)?.delete(ref.cb);
      },
      getActiveViewOfType: () => null,
      getLeavesOfType: () => [],
      containerEl: document.createElement('div'),
    });
    Reflect.set(app, 'metadataCache', { on: () => ({}), getFirstLinkpathDest: () => null });
    Reflect.set(app, 'plugins', {
      plugins: {
        'atlas-vtt': {
          api: {
            apiVersion: { major: 0, minor: 3 },
            companions: { signIn: (c: unknown) => { signInCalls.push(c); return () => undefined; } },
          },
        },
      },
    });

    const cleanups: Array<() => void> = [];
    const plugin = new AtlasBooks(app, { id: 'atlas-books', name: 'Atlas VTT - Books', version: '0.1.4', dir: '.obsidian/plugins/atlas-books' } as never);
    Object.assign(plugin, {
      register: (cb: () => void) => { cleanups.push(cb); },
      registerEvent: () => undefined,
      registerDomEvent: () => undefined,
      registerView: () => undefined,
      registerExtensions: () => undefined,
      addRibbonIcon: () => document.createElement('div'),
      addStatusBarItem: () => document.createElement('div'),
      addCommand: () => undefined,
      addSettingTab: () => undefined,
      registerMarkdownPostProcessor: () => undefined,
      registerEditorExtension: () => undefined,
    });

    await plugin.onload();
    // Obsidian unloads Books before layout becomes ready.
    plugin.onunload();
    for (const cb of cleanups.splice(0)) cb();

    // Later, workspace layout becomes ready.
    for (const cb of readyCbs.splice(0)) cb();

    expect({
      signInCallsAfterUnload: signInCalls.length,
      leakedApiReadyListeners: workspaceListeners.get('atlas-vtt:api-ready')?.size ?? 0,
    }).toEqual({
      signInCallsAfterUnload: 0,
      leakedApiReadyListeners: 0,
    });
  });
});
