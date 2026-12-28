// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { App } from 'obsidian';
import { storeNewVaultDefaults } from '../../src/app/plugin/newVaultDefaults';
import { SettingsService } from '../../src/app/services/SettingsService';
import { memoryPluginData } from '../mocks/pluginData';

type Data = ReturnType<typeof memoryPluginData>;

async function started(data: Data, existingInstallation: boolean): Promise<SettingsService> {
  const settings = new SettingsService(new App(), undefined, data);
  await settings.initialize();
  await storeNewVaultDefaults(settings, existingInstallation);
  return settings;
}

it('gives the tokens of a vault Atlas never ran in the slim iron ring, also after the next start', async () => {
  const data = memoryPluginData(null);
  expect((await started(data, false)).get('tokenRing')).toBe('atlas:iron-slim');
  expect((await started(data, true)).get('tokenRing')).toBe('atlas:iron-slim');
});

it('leaves the tokens of a vault that has Atlas in iron, whether or not it stored settings', async () => {
  const none = memoryPluginData(null);
  expect((await started(none, true)).get('tokenRing')).toBe('atlas:iron');
  expect((await started(memoryPluginData({ diceVolume: 0.5 }), true)).get('tokenRing')).toBe('atlas:iron');
  expect(none.stored()).toBeNull();
});

it('leaves settings another device wrote alone while the library has not arrived', async () => {
  expect((await started(memoryPluginData({ diceVolume: 0.5 }), false)).get('tokenRing')).toBe('atlas:iron');
  expect((await started(memoryPluginData({ tokenRing: null }), false)).get('tokenRing')).toBeNull();
});

it('writes nothing over settings that could not be read', async () => {
  const data = memoryPluginData(null);
  data.loadData = () => Promise.reject(new Error('held by a sync tool'));
  await started(data, false);
  expect(data.stored()).toBeNull();
});
