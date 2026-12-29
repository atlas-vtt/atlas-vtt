// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import { openCommunityPlugins, openPluginPage, openUpdate } from '../../../src/app/updates/pluginPages';

afterEach(() => { vi.restoreAllMocks(); });

describe('handing an update to Obsidian', () => {
  it('opens a plugin\'s page in Obsidian, Atlas\'s by default', () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    openPluginPage('atlas-books');
    openUpdate();
    expect(open.mock.calls.map(([url]) => url)).toEqual(['obsidian://show-plugin?id=atlas-books', 'obsidian://show-plugin?id=atlas-vtt']);
  });

  it('opens Obsidian\'s Community plugins settings where several wait', () => {
    const calls: unknown[][] = [];
    const setting = { open(...args: unknown[]) { calls.push(['open', ...args]); }, openTabById(...args: unknown[]) { calls.push(['openTabById', ...args]); } };
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    openCommunityPlugins({ setting } as unknown as App, 'atlas-books');
    expect(calls).toEqual([['open'], ['openTabById', 'community-plugins']]);
    expect(open).not.toHaveBeenCalled();
  });

  it('falls back to the first part\'s page in an Obsidian without those settings, or where they throw', () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const throwing = { setting: { open: () => { throw new Error('gone'); }, openTabById: () => undefined } };
    for (const app of [{}, { setting: {} }, { setting: { open: () => undefined } }, throwing]) openCommunityPlugins(app as unknown as App, 'atlas-books');
    expect(open.mock.calls.map(([url]) => url)).toEqual(Array.from({ length: 4 }, () => 'obsidian://show-plugin?id=atlas-books'));
  });
});
