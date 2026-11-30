// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from 'obsidian';
import { SettingsService } from '../../src/app/services/SettingsService';
import { showNotice } from '../../src/app/ui/notice';
import { pluginDataStore, RETRY_DELAY_MS } from '../../src/app/plugin/pluginDataStore';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { memoryPluginData } from '../mocks/pluginData';

vi.mock('../../src/app/ui/notice', () => ({ showNotice: vi.fn() }));

const userSettings = { diceDisplay: 'card', hotkeys: { assets: 'q' } };

function unreadable(): ReturnType<typeof memoryPluginData> {
  const data = memoryPluginData(userSettings);
  vi.mocked(data.loadData).mockRejectedValueOnce(new Error('EBUSY: the file is held by a sync tool'));
  return data;
}

describe('SettingsService with a settings file it could not read', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.mocked(showNotice).mockClear();
  });

  it('never writes over the file it could not read, on a change or on unload', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const data = unreadable();
    const settings = new SettingsService(new App(), undefined, data);
    await settings.initialize();

    expect(settings.get('diceDisplay')).not.toBe('card');
    settings.set('diceDisplay', 'fast');
    await settings.saveSettingsNow();

    expect(data.saveData).not.toHaveBeenCalled();
    expect(data.stored()).toEqual(userSettings);
    expect(showNotice).toHaveBeenCalledOnce();
  });

  it('saves again once a later read of the file succeeds', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const data = unreadable();
    const settings = new SettingsService(new App(), undefined, data);
    await settings.initialize();

    await settings.reload();
    expect(settings.get('diceDisplay')).toBe('card');
    settings.set('diceDisplay', 'fast');
    await settings.saveSettingsNow();

    expect(data.stored()).toEqual({ ...userSettings, diceDisplay: 'fast' });
  });

  it('stays unsaved when a later read fails as well', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const data = unreadable();
    const settings = new SettingsService(new App(), undefined, data);
    await settings.initialize();

    vi.mocked(data.loadData).mockRejectedValueOnce(new Error('EBUSY'));
    await settings.reload();
    await settings.saveSettingsNow();

    expect(data.saveData).not.toHaveBeenCalled();
    expect(showNotice).toHaveBeenCalledOnce();
  });

  it('saves on a first run, when there is no file yet', async () => {
    const data = memoryPluginData();
    const settings = new SettingsService(new App(), undefined, data);
    await settings.initialize();

    settings.set('diceDisplay', 'card');
    await settings.saveSettingsNow();

    expect(data.stored()).toMatchObject({ diceDisplay: 'card' });
    expect(showNotice).not.toHaveBeenCalled();
  });
});

describe('SettingsService with a settings file that reads but is no JSON', () => {
  const path = '.obsidian/plugins/atlas-vtt/data.json';
  const copy = '.obsidian/plugins/atlas-vtt/data.broken-2026-11-30-0905.json';

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.mocked(showNotice).mockClear();
  });

  async function startOnBrokenFile(): Promise<{ settings: SettingsService; plugin: ReturnType<typeof memoryPluginData>; files: Map<string, string>; copyFile: ReturnType<typeof vi.spyOn> }> {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 30, 9, 5));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { app, files } = createInMemoryApp({ files: { [path]: '{"diceDisplay":"ca' } });
    const copyFile = vi.spyOn(app.vault.adapter, 'copy');
    // Obsidian logs a data.json it cannot parse and returns undefined
    const plugin = memoryPluginData();
    vi.mocked(plugin.loadData).mockResolvedValue(undefined);
    const settings = new SettingsService(app, undefined, pluginDataStore(plugin, app.vault.adapter, path));
    return { settings, plugin, files, copyFile };
  }

  async function initialize(settings: SettingsService): Promise<void> {
    const loading = settings.initialize();
    await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS);
    await loading;
  }

  it('keeps a copy beside it, says where, and saves the fresh settings', async () => {
    const { settings, plugin, files } = await startOnBrokenFile();
    await initialize(settings);

    expect(files.get(copy)).toBe('{"diceDisplay":"ca');
    expect(showNotice).toHaveBeenCalledOnce();
    expect(vi.mocked(showNotice).mock.calls[0]?.[0]).toContain(copy);

    settings.set('diceDisplay', 'fast');
    await settings.saveSettingsNow();
    expect(plugin.stored()).toMatchObject({ diceDisplay: 'fast' });
  });

  it('saves nothing when the copy cannot be written', async () => {
    const { settings, plugin, copyFile } = await startOnBrokenFile();
    copyFile.mockRejectedValue(new Error('EACCES'));
    await initialize(settings);

    settings.set('diceDisplay', 'fast');
    await settings.saveSettingsNow();
    expect(plugin.saveData).not.toHaveBeenCalled();
  });
});
