// @vitest-environment jsdom
import type { Plugin } from 'obsidian';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AtlasAccount } from '../../../src/app/account/AtlasAccount';
import { CampaignPlay } from '../../../src/app/campaigns/campaignPlay';
import { registerOnlinePlay } from '../../../src/app/plugin/onlinePlay';
import * as campaignMapPicture from '../../../src/app/services/campaignMapPicture';
import { PlayerWindowService } from '../../../src/app/services/PlayerWindowService';
import { playerWindowStore, resetPlayerWindowStore } from '../../../src/app/stores/playerWindowStore';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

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

/** A plugin that records its children, cleanups and commands, in a vault that says a campaign is played. */
function host(): { plugin: Plugin; children: Set<unknown>; commands: Map<string, (checking: boolean) => boolean>; unload(): void } {
  const children = new Set<unknown>();
  const commands = new Map<string, (checking: boolean) => boolean>();
  const cleanups: Array<() => void> = [];
  const { app, localStorage } = createInMemoryApp();
  localStorage.set('atlas-vtt:table-campaign', 'a'.repeat(24));
  const plugin = {
    app,
    register: (cleanup: () => void): void => { cleanups.push(cleanup); },
    registerEvent: (): void => undefined,
    addCommand: (command: { id: string; checkCallback: (checking: boolean) => boolean }): void => void commands.set(command.id, command.checkCallback),
    addChild: <T>(child: T): T => (children.add(child), child),
  } as unknown as Plugin;
  // Obsidian's Component.unload runs registered cleanups last-in, first-out
  const unload = (): void => {
    while (cleanups.length > 0) cleanups.pop()?.();
  };
  return { plugin, children, commands, unload };
}

afterEach(() => {
  obsidian.recent = true;
  resetPlayerWindowStore();
  vi.restoreAllMocks();
});

describe('online play, loaded with the plugin', () => {
  it('loads once, with its settings and commands, and keeps the played campaign for its table', () => {
    const { plugin, children, commands, unload } = host();
    const online = registerOnlinePlay(plugin, ACCOUNT);
    try {
      expect(children.size).toBe(1);
      expect(online.settingsSections()).toHaveLength(1);
      expect(commands.size).toBe(6);
      expect(commands.get('start-online-table')?.(true)).toBe(true);
      expect(CampaignPlay.forApp(plugin.app).playing()).toBe('a'.repeat(24));
    } finally {
      unload();
    }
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

  it('stops following the world map curtain before clearing the world map gate on unload', async () => {
    const { plugin, unload } = host();
    vi.spyOn(campaignMapPicture, 'nextCampaignMapPicture').mockResolvedValue({ kind: 'unchanged' });
    vi.spyOn(PlayerWindowService, 'getInstance').mockReturnValue({ getWindow: () => window } as unknown as PlayerWindowService);
    registerOnlinePlay(plugin, ACCOUNT);
    playerWindowStore.setState({ isOpen: true, curtain: true });
    await new Promise((resolve) => setTimeout(resolve, 0));

    const scheduled = vi.spyOn(window, 'setTimeout');
    unload();
    expect(scheduled).not.toHaveBeenCalled();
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
