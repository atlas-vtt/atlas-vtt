import type { Command, Plugin } from 'obsidian';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../src/app/atlas-view', () => ({ AtlasView: class AtlasView {} }));
vi.mock('../../src/app/dashboard-view', () => ({ DASHBOARD_VIEW_TYPE: 'dashboard' }));
vi.mock('../../src/app/services/PlayerWindowPresenter', () => ({ presentActiveTab: vi.fn(), openPlayerWindow: vi.fn() }));
vi.mock('../../src/app/services/TokenStatblockLinkService', () => ({ TokenStatblockLinkService: {} }));
vi.mock('../../src/app/plugin/cleanupMissingAssets', () => ({ cleanupMissingAssets: vi.fn() }));

import { registerCommands, type CommandDependencies } from '../../src/app/plugin/registerCommands';
import { setGmScreenHost, type GmScreenHost } from '../../src/app/online/gmScreen/gmScreenSlot';

describe('Obsidian panel toggle commands', () => {
  it('keeps supported commands available without retired features', () => {
    const commands: Command[] = [];
    const plugin = {
      app: { workspace: {} },
      addCommand: (command: Command) => commands.push(command),
      addRibbonIcon: vi.fn(),
    } as unknown as Plugin;

    registerCommands(plugin, {} as CommandDependencies);

    const ids = commands.map((command) => command.id);
    expect(ids).toEqual(expect.arrayContaining([
      'open-dashboard', 'open-scene-browser', 'import-statblock-tokens',
    ]));
    expect(ids).not.toContain('open-music-player');
    expect(ids).not.toContain('optimize-vault-images');
    expect(ids).not.toContain('optimize-folder-images');
    expect(ids).not.toContain('new-map-from-image');
  });

  it.each([
    ['toggle-initiative-tracker', 'initiativeTrackerOpen'],
    ['toggle-dice-log', 'isDiceLogOpen'],
  ] as const)('%s checks availability without mutation and toggles only the active view', (id, field) => {
    const makeView = () => {
      const state = {
        initiativeTrackerOpen: false,
        isDiceLogOpen: false,
        setInitiativeTrackerOpen: (open: boolean) => { state.initiativeTrackerOpen = open; },
        setDiceLogOpen: (open: boolean) => { state.isDiceLogOpen = open; },
      };
      return { getStore: () => ({ getState: () => state }) };
    };
    const first = makeView();
    const second = makeView();
    let activeView: ReturnType<typeof makeView> | null = first;
    const commands: Command[] = [];
    const plugin = {
      app: { workspace: { getActiveViewOfType: () => activeView } },
      addCommand: (command: Command) => commands.push(command),
      addRibbonIcon: vi.fn(),
    } as unknown as Plugin;
    registerCommands(plugin, {} as CommandDependencies);
    const command = commands.find((entry) => entry.id === id);
    expect(command).toBeDefined();
    expect(command!.checkCallback!(true)).toBe(true);
    expect(first.getStore().getState()[field]).toBe(false);
    expect(command!.checkCallback!(false)).toBe(true);
    expect(first.getStore().getState()[field]).toBe(true);
    command!.checkCallback!(false);
    expect(first.getStore().getState()[field]).toBe(false);

    activeView = second;
    command!.checkCallback!(false);
    expect(second.getStore().getState()[field]).toBe(true);
    expect(first.getStore().getState()[field]).toBe(false);
    activeView = null;
    expect(command!.checkCallback!(true)).toBe(false);
    expect(command!.checkCallback!(false)).toBe(false);
  });
});

describe('Toggle loot roller command', () => {
  it('opens and closes the loot roller of the active map view only', () => {
    const lootRoller = { open: false };
    const state = {
      lootRoller,
      setLootRollerOpen: (open: boolean) => { state.lootRoller = { ...state.lootRoller, open }; },
    };
    let activeView: { getStore: () => { getState: () => typeof state } } | null = { getStore: () => ({ getState: () => state }) };
    const commands: Command[] = [];
    const plugin = {
      app: { workspace: { getActiveViewOfType: () => activeView } },
      addCommand: (command: Command) => commands.push(command),
      addRibbonIcon: vi.fn(),
    } as unknown as Plugin;
    registerCommands(plugin, {} as CommandDependencies);
    const command = commands.find((entry) => entry.id === 'toggle-loot-roller');

    expect(command!.checkCallback!(true)).toBe(true);
    expect(state.lootRoller.open).toBe(false);
    command!.checkCallback!(false);
    expect(state.lootRoller.open).toBe(true);
    command!.checkCallback!(false);
    expect(state.lootRoller.open).toBe(false);
    activeView = null;
    expect(command!.checkCallback!(true)).toBe(false);
  });
});

describe('Forget explored areas command', () => {
  it('is offered only on a lit scene and asks that view to forget its explored memory', () => {
    const emit = vi.fn();
    const state = { lighting: { enabled: false, ambient: 1 } };
    let activeView: unknown = {
      getStore: () => ({ getState: () => state }),
      serviceManager: { getEventBus: () => ({ emit }) },
    };
    const commands: Command[] = [];
    const plugin = {
      app: { workspace: { getActiveViewOfType: () => activeView } },
      addCommand: (command: Command) => commands.push(command),
      addRibbonIcon: vi.fn(),
    } as unknown as Plugin;
    registerCommands(plugin, {} as CommandDependencies);
    const command = commands.find((entry) => entry.id === 'reset-explored-areas');

    expect(command!.checkCallback!(true)).toBe(false);
    state.lighting.enabled = true;
    expect(command!.checkCallback!(true)).toBe(true);
    expect(emit).not.toHaveBeenCalled();
    command!.checkCallback!(false);
    expect(emit).toHaveBeenCalledWith('lighting-reset-explored');
    activeView = null;
    expect(command!.checkCallback!(true)).toBe(false);
  });
});
describe('the command that opens Sidekick', () => {
  it('is offered on a map while online play is loaded, and opens that map\'s DM screen', () => {
    const state = { isDMScreenOpen: false, setDMScreenOpen: (open: boolean): void => { state.isDMScreenOpen = open; } };
    let activeView: unknown = { getStore: () => ({ getState: () => state }) };
    const commands: Command[] = [];
    const plugin = {
      app: { workspace: { getActiveViewOfType: () => activeView } },
      addCommand: (command: Command) => commands.push(command),
      addRibbonIcon: vi.fn(),
    } as unknown as Plugin;
    registerCommands(plugin, {} as CommandDependencies);
    const command = commands.find((entry) => entry.id === 'open-sidekick');

    expect(command?.name).toBe('Open Sidekick');
    expect(command!.checkCallback!(true)).toBe(false);
    setGmScreenHost({} as GmScreenHost);
    try {
      expect(command!.checkCallback!(true)).toBe(true);
      expect(state.isDMScreenOpen).toBe(false);
      command!.checkCallback!(false);
      expect(state.isDMScreenOpen).toBe(true);
      activeView = null;
      expect(command!.checkCallback!(true)).toBe(false);
    } finally {
      setGmScreenHost(null);
    }
  });
});
