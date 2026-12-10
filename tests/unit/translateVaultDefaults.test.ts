import { afterEach, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import { DND_5E } from '../../src/app/gameSystems/presets/dnd5e';
import { setLocale } from '../../src/app/i18n';
import { TRANSLATIONS } from '../../src/app/i18n/languages';
import { translateVaultDefaults } from '../../src/app/services/translateVaultDefaults';

const { assetService, files, campaigns } = vi.hoisted(() => ({
  assetService: { getCollections: vi.fn(), getCollectionSettings: vi.fn(), updateCollectionSettings: vi.fn() },
  files: { load: vi.fn(), flush: vi.fn(), onDisk: vi.fn() },
  campaigns: { list: vi.fn(), get: vi.fn(), update: vi.fn() },
}));

vi.mock('../../src/app/services/AssetService', () => ({ AssetService: { getInstance: () => assetService } }));
vi.mock('../../src/app/campaigns/CampaignFiles', () => ({ CampaignFiles: { forApp: () => files } }));
vi.mock('../../src/app/campaigns/CampaignService', () => ({
  CampaignService: class {
    list = campaigns.list;
    get = campaigns.get;
    update = campaigns.update;
  },
}));

afterEach(() => {
  setLocale('en', TRANSLATIONS);
  vi.resetAllMocks();
});

it('saves translated fields in collections and editable campaigns and skips readonly campaigns', async () => {
  setLocale('it', TRANSLATIONS);
  const settings = { systemPresetId: DND_5E.id, gridDefaults: DND_5E.rules.gridDefaults, conditions: DND_5E.rules.conditions };
  assetService.getCollections.mockResolvedValue([{ id: 'my-collection' }]);
  assetService.getCollectionSettings.mockReturnValue(settings);
  campaigns.list.mockReturnValue([{ id: 'my-campaign', system: settings }, { id: 'readonly', system: settings, readOnly: true }]);
  campaigns.get.mockReturnValue({ system: settings });
  campaigns.update.mockImplementation((_id, { system }) => { files.onDisk.mockResolvedValue({ system: { ...settings, ...system } }); });

  expect(await translateVaultDefaults({} as App)).toEqual({ found: 34, translated: 34, failed: 0 });
  const changes = assetService.updateCollectionSettings.mock.calls[0]?.[1];
  expect(changes.conditions[0]).toMatchObject({ name: 'Accecato', id: 'dnd5e-blinded' });
  expect(changes.movement.steps.map((step: { name: string }) => step.name)).toEqual(['Movimento', 'Scatto']);
  expect(campaigns.update).toHaveBeenCalledExactlyOnceWith('my-campaign', { system: changes });
});
