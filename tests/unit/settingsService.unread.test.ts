// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from 'obsidian';
import { SettingsService } from '../../src/app/services/SettingsService';
import { showNotice } from '../../src/app/ui/notice';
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
