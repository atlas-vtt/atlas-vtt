import type { App } from 'obsidian';
import { CampaignFiles } from '../campaigns/CampaignFiles';
import { CampaignService } from '../campaigns/CampaignService';
import { readCampaignSystem } from '../campaigns/campaignSystem';
import type { RulesSettings } from '../gameSystems/mapRules';
import { translateRuleDefaults } from '../gameSystems/translateRuleDefaults';
import type { OneShotCounts } from '../ui/oneShotTranslation';
import { AssetService } from './AssetService';

interface RulesTarget {
  read: () => RulesSettings | undefined;
  save: (changes: Partial<RulesSettings>) => Promise<void>;
}

/** Runs every registered One-shot field against each editable, saved rules scope. */
export async function translateVaultDefaults(app: App): Promise<OneShotCounts> {
  const assets = AssetService.getInstance(app);
  const collections = await assets.getCollections();
  const files = CampaignFiles.forApp(app);
  const targets: RulesTarget[] = collections.map(({ id }) => ({
    read: () => assets.getCollectionSettings(id),
    save: (changes) => assets.updateCollectionSettings(id, changes),
  }));
  if (files) {
    await files.load();
    const campaigns = new CampaignService(files);
    for (const { id, system, readOnly } of campaigns.list()) {
      if (!system || readOnly) continue;
      targets.push({
        read: () => campaigns.get(id)?.system,
        save: async (changes) => {
          campaigns.update(id, { system: changes });
          await files.flush();
          const saved = readCampaignSystem((await files.onDisk(id))?.system);
          if (!saved || !hasTranslatedNames(saved, changes)) throw new Error('Campaign translation did not reach disk.');
        },
      });
    }
  }

  let found = 0, translated = 0, failed = 0;
  for (const target of targets) {
    const settings = target.read();
    if (!settings) continue;
    const plan = translateRuleDefaults(settings);
    found += plan.found;
    if (plan.translated === 0) continue;
    try {
      await target.save(plan.changes);
      translated += plan.translated;
    } catch (error) {
      console.error('[Atlas] Saving One-shot translations failed:', error);
      failed++;
    }
  }
  return { found, translated, failed };
}

function hasTranslatedNames(saved: RulesSettings, changes: Partial<RulesSettings>): boolean {
  return (changes.conditions?.every((entry) => saved.conditions.some((item) => item.id === entry.id && item.name === entry.name)) ?? true)
    && (changes.movement?.steps.every((step, index) => saved.movement?.steps[index]?.name === step.name) ?? true);
}
