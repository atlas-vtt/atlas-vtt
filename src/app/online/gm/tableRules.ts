import type { App } from 'obsidian';
import { CampaignFiles } from '../../campaigns/CampaignFiles';
import { CampaignService } from '../../campaigns/CampaignService';
import type { RulesSettings } from '../../gameSystems/mapRules';
import { viewOfRules } from '../../gameSystems/rulesView';
import { sameSystemRules } from '../../gameSystems/systemRules';
import { AssetService } from '../../services/AssetService';
import { diceSetsOf } from '../../services/diceSets/collectionDiceSets';
import { systemPresetsOf } from '../../services/mapCollectionRules';
import type { DiceSet } from '../../types/diceSetTypes';
import type { SystemPreset, SystemRules } from '../../types/systemPresetTypes';

/** Whose game system the maps of a campaign's table play by. */
export type RulesOwner = 'campaign' | 'collection';

/** Default widgets are made with a scene, so they are no rule a table changes. */
const played = (settings: RulesSettings, presets: readonly SystemPreset[], sets: readonly DiceSet[]): SystemRules => {
  const { defaultWidgets: _widgets, ...rules } = viewOfRules(settings, presets, sets).systemRules;
  return rules;
};

/** Whether tokens show the same by both rules: the same system, and every condition and resource they may hold known to the campaign's. */
function sameOnTokens(campaign: RulesSettings, collection: RulesSettings, presets: readonly SystemPreset[], sets: readonly DiceSet[]): boolean {
  const conditions = new Set(campaign.conditions.map((condition) => condition.id));
  const resources = new Set((campaign.resources ?? []).map((resource) => resource.key));
  return collection.conditions.every((condition) => conditions.has(condition.id))
    && (collection.resources ?? []).every((resource) => resources.has(resource.key))
    && sameSystemRules(played(campaign, presets, sets), played(collection, presets, sets));
}

/** Whose rules a map plays by, the campaign's or its collection's; null where there is no choice: no system of its own, or none that differs. */
export function tableRules(campaign: { readonly system?: RulesSettings; readonly restingSystem?: RulesSettings }, collection: RulesSettings, presets: readonly SystemPreset[], sets: readonly DiceSet[]): RulesOwner | null {
  const own = campaign.system ?? campaign.restingSystem;
  if (own === undefined || sameOnTokens(own, collection, presets, sets)) return null;
  return campaign.system === undefined ? 'collection' : 'campaign';
}

/** The choice for the campaign `campaignId` on the map at `mapPath`; null also for a map outside every collection, which has no rules of its own. */
export function appTableRules(app: App, campaignId: string, mapPath: string | null): RulesOwner | null {
  const files = CampaignFiles.forApp(app);
  const campaign = files === undefined ? undefined : new CampaignService(files).get(campaignId);
  if (campaign === undefined || campaign.readOnly === true || mapPath === null) return null;
  const assets = AssetService.getInstance(app);
  const collectionId = assets.getCollectionForMap(mapPath);
  if (collectionId === null) return null;
  return tableRules(campaign, assets.getCollectionSettings(collectionId), systemPresetsOf(app), diceSetsOf(app));
}
