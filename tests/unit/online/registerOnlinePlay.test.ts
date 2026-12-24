// @vitest-environment jsdom
import type { Plugin } from 'obsidian';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AtlasAccount } from '../../../src/app/account/AtlasAccount';
import { CampaignPlay } from '../../../src/app/campaigns/campaignPlay';
import { registerOnlinePlay } from '../../../src/app/plugin/onlinePlay';

const obsidian = vi.hoisted(() => ({ recent: true }));
vi.mock('../../../src/app/account/tokenStore.ts', async (original) => ({
  ...await original<typeof import('../../../src/app/account/tokenStore.ts')>(),
  onlinePlayAvailable: (): boolean => obsidian.recent,
}));
vi.mock('../../../src/app/online/gm/OnlineFeature.ts', () => ({
  OnlineFeature: class {
    settingsSections = (): unknown[] => [{ heading: 'Online account', rows: [] }];
    runCommand = (): boolean => true;
  },
}));

/** The plugin's account; the mocked feature never reads it. */
const ACCOUNT = {} as AtlasAccount;

/** A plugin that records its children and commands, in a vault that says a campaign is played. */
function host(): { plugin: Plugin; children: Set<unknown>; commands: Map<string, (checking: boolean) => boolean> } {
  const children = new Set<unknown>();
  const commands = new Map<string, (checking: boolean) => boolean>();
  const local = new Map<string, unknown>([['atlas-vtt:table-campaign', 'a'.repeat(24)]]);
  const plugin = {
    app: { vault: { adapter: {}, on: (): object => ({}) }, loadLocalStorage: (key: string): unknown => local.get(key) ?? null, saveLocalStorage: (key: string, value: unknown): void => void local.set(key, value) },
    register: (): void => undefined,
    registerEvent: (): void => undefined,
    addCommand: (command: { id: string; checkCallback: (checking: boolean) => boolean }): void => void commands.set(command.id, command.checkCallback),
    addChild: <T>(child: T): T => (children.add(child), child),
  } as unknown as Plugin;
  return { plugin, children, commands };
}

afterEach(() => { obsidian.recent = true; });

describe('online play, loaded with the plugin', () => {
  it('loads once, with its settings and commands, and keeps the played campaign for its table', () => {
    const { plugin, children, commands } = host();
    const online = registerOnlinePlay(plugin, ACCOUNT);
    expect(children.size).toBe(1);
    expect(online.settingsSections()).toHaveLength(1);
    expect(commands.size).toBe(6);
    expect(commands.get('start-online-table')?.(true)).toBe(true);
    expect(CampaignPlay.forApp(plugin.app).playing()).toBe('a'.repeat(24));
  });

  it('loads nothing, offers nothing and plays no campaign in an Obsidian without secret storage', () => {
    obsidian.recent = false;
    const { plugin, children, commands } = host();
    const online = registerOnlinePlay(plugin, ACCOUNT);
    expect(children.size).toBe(0);
    expect(online.settingsSections()).toEqual([]);
    expect(online.chat()).toBeNull();
    expect(commands.size).toBe(0);
    expect(CampaignPlay.forApp(plugin.app).playing()).toBeNull();
  });
});

describe("online play's timers across an unload and a load", () => {
  it('fire again after they were stopped', async () => {
    const { companionTimers, stopCompanionTimers } = await import('../../../src/app/online/gm/companionTimers.ts');
    const first = companionTimers();
    stopCompanionTimers();
    const second = companionTimers();
    expect(second).not.toBe(first);
    const fired = await new Promise<boolean>((resolve) => {
      second.setTimer(() => resolve(true), 1);
      setTimeout(() => resolve(false), 500);
    });
    stopCompanionTimers();
    expect(fired).toBe(true);
  });
});
