// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pluginDataStore, RETRY_DELAY_MS } from '../../src/app/plugin/pluginDataStore';
import { BrokenSettingsFile } from '../../src/app/services/preferences/settingsFile';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { memoryPluginData } from '../mocks/pluginData';

const DIR = '.obsidian/plugins/atlas-vtt';
const PATH = `${DIR}/data.json`;

/** A data file Obsidian's `loadData` could not read: it logs the file and returns `undefined`. */
function unreadByObsidian(): ReturnType<typeof memoryPluginData> {
  const plugin = memoryPluginData({ diceDisplay: 'card' });
  vi.mocked(plugin.loadData).mockResolvedValue(undefined);
  return plugin;
}

async function brokenFileError(loading: Promise<unknown>): Promise<BrokenSettingsFile> {
  const caught = loading.catch((error: unknown) => error);
  await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS);
  const error = await caught;
  expect(error).toBeInstanceOf(BrokenSettingsFile);
  return error as BrokenSettingsFile;
}

describe('pluginDataStore', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 30, 9, 5));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('reads a missing data file as none, a first run', async () => {
    const plugin = memoryPluginData();
    vi.mocked(plugin.loadData).mockResolvedValue(null);
    const { app } = createInMemoryApp();
    const data = pluginDataStore(plugin, app.vault.adapter, PATH);

    await expect(data.loadData()).resolves.toBeNull();
    expect(plugin.loadData).toHaveBeenCalledOnce();
  });

  it('throws for a data file that is there and cannot be read at all, after one more try', async () => {
    const plugin = unreadByObsidian();
    const { app } = createInMemoryApp({ files: { [PATH]: '{"diceDisplay":"card"}' } });
    vi.spyOn(app.vault.adapter, 'read').mockRejectedValue(new Error('EBUSY: held by a sync tool'));
    const data = pluginDataStore(plugin, app.vault.adapter, PATH);

    const loading = data.loadData().catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS);
    const error = await loading;
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(BrokenSettingsFile);
    expect(plugin.loadData).toHaveBeenCalledTimes(2);
  });

  it('reads the file on the second try when a sync tool held it at first', async () => {
    const plugin = memoryPluginData({ diceDisplay: 'card' });
    vi.mocked(plugin.loadData).mockResolvedValueOnce(undefined);
    const { app } = createInMemoryApp({ files: { [PATH]: '{"diceDisplay":"card"}' } });
    vi.spyOn(app.vault.adapter, 'read').mockRejectedValueOnce(new Error('EBUSY'));
    const data = pluginDataStore(plugin, app.vault.adapter, PATH);

    const loading = data.loadData();
    await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS);
    await expect(loading).resolves.toEqual({ diceDisplay: 'card' });
  });

  it.each([['empty', ''], ['cut off', '{"diceDisplay":"ca']])('tells a file that reads but is %s apart, and moves it aside, so the next start is a first run', async (_name, text) => {
    const { app, files } = createInMemoryApp({ files: { [PATH]: text } });
    const data = pluginDataStore(unreadByObsidian(), app.vault.adapter, PATH);

    const broken = await brokenFileError(data.loadData());
    expect(files.has(`${DIR}/data.broken-2026-11-30-0905.json`)).toBe(false);
    await expect(broken.keepAside()).resolves.toBe(`${DIR}/data.broken-2026-11-30-0905.json`);

    expect(files.get(`${DIR}/data.broken-2026-11-30-0905.json`)).toBe(text);
    expect(files.has(PATH)).toBe(false);
  });

  it('keeps the file where it is when it cannot be moved', async () => {
    const { app, files } = createInMemoryApp({ files: { [PATH]: '{' } });
    vi.spyOn(app.vault.adapter, 'rename').mockRejectedValue(new Error('EBUSY: held open'));
    const data = pluginDataStore(unreadByObsidian(), app.vault.adapter, PATH);

    await expect((await brokenFileError(data.loadData())).keepAside()).rejects.toThrow('EBUSY');
    expect(files.get(PATH)).toBe('{');
  });

  it('never writes over an earlier copy', async () => {
    const earlier = `${DIR}/data.broken-2026-11-30-0905.json`;
    const { app, files } = createInMemoryApp({ files: { [PATH]: '{', [earlier]: 'earlier' } });
    const data = pluginDataStore(unreadByObsidian(), app.vault.adapter, PATH);

    const copy = await (await brokenFileError(data.loadData())).keepAside();

    expect(copy).not.toBe(earlier);
    expect(files.get(earlier)).toBe('earlier');
    expect(files.get(copy)).toBe('{');
  });

  it('reads a file a sync tool finished between Obsidian\'s read and its own', async () => {
    const { app } = createInMemoryApp({ files: { [PATH]: '{"diceDisplay":"card"}' } });
    const data = pluginDataStore(unreadByObsidian(), app.vault.adapter, PATH);

    await expect(data.loadData()).resolves.toEqual({ diceDisplay: 'card' });
  });

  it('saves through the plugin', async () => {
    const plugin = memoryPluginData();
    const { app } = createInMemoryApp();
    await pluginDataStore(plugin, app.vault.adapter, PATH).saveData({ diceDisplay: 'fast' });
    expect(plugin.stored()).toEqual({ diceDisplay: 'fast' });
  });
});
