import type { App } from 'obsidian';
import { systemPresetsOf } from '../services/mapCollectionRules';
import { collectionStatblockRoles } from '../statblocks/roles/collectionStatblockRoles';
import type { StatblockRole } from '../statblocks/model/roleTypes';
import type { SystemPreset } from '../types/systemPresetTypes';
import type { GameSystemSummary, StatblockRoleSummary } from './apiTypes';

export function roleSummaries(roles: readonly StatblockRole[]): readonly StatblockRoleSummary[] {
  return Object.freeze(roles.map((role) => Object.freeze({ id: role.id, name: role.name, templateId: role.templateId })));
}

/** A preset's roles as a collection set from it gets them, so a preset that names none answers the generic pair. */
function summary(preset: SystemPreset): GameSystemSummary {
  const roles = collectionStatblockRoles({ systemPresetId: preset.id }, [preset]);
  return Object.freeze({
    id: preset.id,
    name: preset.name,
    builtIn: preset.builtIn,
    statblockRoles: roleSummaries(roles),
  });
}

/** `gameSystems.list`: the built-in systems, then the user's by name. */
export function gameSystemSummaries(app: App): readonly GameSystemSummary[] {
  return Object.freeze(systemPresetsOf(app).map(summary));
}
