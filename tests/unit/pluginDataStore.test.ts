// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pluginDataStore, RETRY_DELAY_MS } from '../../src/app/plugin/pluginDataStore';
import { memoryPluginData } from '../mocks/pluginData';

describe('pluginDataStore', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('reads a missing data file as none, a first run', async () => {
    const plugin = memoryPluginData();
    vi.mocked(plugin.loadData).mockResolvedValue(null);
    const data = pluginDataStore(plugin, async () => false);

    await expect(data.loadData()).resolves.toBeNull();
    expect(plugin.loadData).toHaveBeenCalledOnce();
  });

  it('throws for a data file that is there and that Obsidian could not read, after one more try', async () => {
    const plugin = memoryPluginData({ diceDisplay: 'card' });
    vi.mocked(plugin.loadData).mockResolvedValue(undefined);
    const data = pluginDataStore(plugin, async () => true);

    const loading = expect(data.loadData()).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS);
    await loading;
    expect(plugin.loadData).toHaveBeenCalledTimes(2);
  });

  it('reads the file on the second try when a sync tool held it at first', async () => {
    const plugin = memoryPluginData({ diceDisplay: 'card' });
    vi.mocked(plugin.loadData).mockResolvedValueOnce(undefined);
    const data = pluginDataStore(plugin, async () => true);

    const loading = data.loadData();
    await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS);
    await expect(loading).resolves.toEqual({ diceDisplay: 'card' });
  });

  it('saves through the plugin', async () => {
    const plugin = memoryPluginData();
    await pluginDataStore(plugin, async () => true).saveData({ diceDisplay: 'fast' });
    expect(plugin.stored()).toEqual({ diceDisplay: 'fast' });
  });
});
