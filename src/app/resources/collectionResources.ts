import { BUILT_IN_SYSTEM_PRESETS } from '../gameSystems/builtInPresets';
import { collectionRulesForMap, rulesForMap, type MapRules, type RulesLookup } from '../gameSystems/mapRules';
import type { CollectionSettings } from '../types/collectionSettingsTypes';
import type { SystemPreset } from '../types/systemPresetTypes';
import { HP_RESOURCE, withLegacyBars } from './resourceDefinitions';
import { readingParts } from './otherReadings';
import { isHitPointsKey, normalizedKey } from './resourceFields';
import { MAX_RESOURCES, type Reading, type ResourceDefinition } from './resourceTypes';

/**
 * The resources of a collection. One saved before resources existed reads as its
 * preset's with the secondary bar its default widgets switched on, until
 * `storeLegacyResources` has looked at its scenes and stored the list.
 */
export function collectionResources(
  settings: Pick<CollectionSettings, 'resources' | 'defaultWidgets' | 'systemPresetId'>,
): ResourceDefinition[] {
  // Capped here too: settings can arrive without passing the index's parser (an import in this session)
  return (settings.resources ?? legacyCollectionResources(settings, BUILT_IN_SYSTEM_PRESETS)).slice(0, MAX_RESOURCES);
}

/**
 * Definitions for a collection saved before resources existed: its recorded
 * preset's (HP without one), with the secondary bar the collection's own default
 * widgets switched on or off, or one of its scenes shows (`usedInScenes`).
 */
export function legacyCollectionResources(
  settings: Pick<CollectionSettings, 'defaultWidgets' | 'systemPresetId'>,
  presets: readonly SystemPreset[],
  usedInScenes = false,
): ResourceDefinition[] {
  const preset = presets.find((p) => p.id === settings.systemPresetId);
  const resources = preset?.rules.resources ? structuredClone(preset.rules.resources) : [{ ...HP_RESOURCE }];
  return withLegacyBars(resources, settings.defaultWidgets, usedInScenes);
}

/**
 * The resources tokens on a map track: those of its rules (the played campaign's system, else its
 * collection's). A map outside every collection keeps the two bars every map had, each shown by the
 * map's own switch. A map in a collection the index does not know (yet) tracks HP.
 */
export function mapResources(lookup: RulesLookup, mapPath: string | null | undefined): ResourceDefinition[] {
  return resourcesOf(rulesForMap(lookup, mapPath));
}

function resourcesOf({ source, settings }: MapRules): ResourceDefinition[] {
  if (settings) return collectionResources(settings);
  const outsideCollections = source.kind === 'none' && source.outsideCollections;
  return outsideCollections ? withLegacyBars([{ ...HP_RESOURCE }], undefined, true) : [{ ...HP_RESOURCE }];
}

/** The two rules a map's tokens may hold their resources by, and which of them applies now. */
export interface ResourceRules {
  /** What the map's own rules track: its collection's, whatever is played. */
  readonly collection: readonly ResourceDefinition[];
  /** What the played campaign's own system tracks, also while it rests; null while none is played or it has none. */
  readonly campaign: readonly ResourceDefinition[] | null;
  /** Whose apply: the campaign's system may rest while its maps play by their collections' rules. */
  readonly plays: 'collection' | 'campaign';
  /** False while the asset index does not know the map's collection yet: `collection` is a stand-in then. */
  readonly known: boolean;
}

export type ResourceRulesProvider = () => ResourceRules;

function rulesBeside(lookup: RulesLookup, own: MapRules): ResourceRules {
  const played = lookup.playedSystem();
  const campaign = played?.settings ?? lookup.restingSystem?.() ?? null;
  return {
    collection: resourcesOf(own),
    campaign: campaign && collectionResources(campaign),
    plays: played ? 'campaign' : 'collection',
    known: own.source.kind !== 'none' || own.source.outsideCollections,
  };
}

/** The resources a token on the map at `mapPath` holds by its collection's rules and by the played campaign's. */
export const resourceRules = (lookup: RulesLookup, mapPath: string | null | undefined): ResourceRules =>
  rulesBeside(lookup, collectionRulesForMap(lookup, mapPath));

/** The same for a character of the collection `id`, whatever map it is on. */
export const characterResourceRules = (lookup: RulesLookup, id: string): ResourceRules =>
  rulesBeside(lookup, { source: { kind: 'collection', id }, settings: lookup.getCollectionSettings(id) });

/** The resources that apply now. */
export const playedResources = ({ collection, campaign, plays }: ResourceRules): readonly ResourceDefinition[] =>
  (plays === 'campaign' && campaign ? campaign : collection);

/** Every resource a map's tokens show or keep for later in `resources`: those that apply now, and the collection's further ones. */
export function heldResources(rules: ResourceRules): readonly ResourceDefinition[] {
  const played = playedResources(rules);
  return [...played, ...rules.collection.filter(({ key }) => !played.some((each) => each.key === key))];
}

/** How a definition reads its resource. Names a statblock answers alike (`hp` and `Hit Points`, `max_stress` and `Max Stress`) are one field. */
export function readingOf({ field, direction }: Pick<ResourceDefinition, 'field' | 'direction'>): Reading {
  return `${direction}:${isHitPointsKey(field) ? 'hp' : normalizedKey(field)}`;
}

const readingIn = (definitions: readonly ResourceDefinition[] | null, key: string): Reading | undefined => {
  const definition = definitions?.find((each) => each.key === key);
  return definition && readingOf(definition);
};

/** How the campaign's own system reads `key`; undefined where it has none or does not track it. */
export const campaignReading = ({ campaign }: ResourceRules, key: string): Reading | undefined => readingIn(campaign, key);

/**
 * By which reading the rules have a token hold `key`: `home` the collection's, `shown` the one that
 * applies now. A resource only the campaign tracks is at home the number a statblock may keep under
 * that name. Null where neither tracks it.
 */
export function readingsOf(rules: ResourceRules, key: string): { home: Reading; shown: Reading } | null {
  const campaign = campaignReading(rules, key);
  const home = readingIn(rules.collection, key) ?? (campaign && readingOf({ ...readingParts(campaign), field: key }));
  return home ? { home, shown: (rules.plays === 'campaign' && campaign) || home } : null;
}
