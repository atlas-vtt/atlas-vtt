import type { App } from 'obsidian';
import { t } from '../i18n';
import { SettingsService } from '../services/SettingsService';

/**
 * Features the GM switches on in the command palette's Experimental features page or in Atlas'
 * settings tab. All are off until then, and the choice is stored in Atlas' settings
 * (`AtlasSettings.experimental`) under the feature's id, so never rename one.
 */
export const EXPERIMENTAL_SWITCHES = [
  {
    id: 'roomBucket',
    label: t('rooms.experimental.label'),
    hint: t('rooms.experimental.hint'),
  },
] as const;

export type ExperimentalFeatureId = (typeof EXPERIMENTAL_SWITCHES)[number]['id'];

/**
 * Every id a switch was stored under: the switches', and those of features that are no longer
 * experimental (`statblockEditor` for statblock templates, `onlinePlay`). A GM's `data.json` may
 * still hold such a switch; nothing reads it, and no other feature may take the id.
 */
export const EXPERIMENTAL_FEATURES: readonly { id: string }[] = [{ id: 'statblockEditor' }, { id: 'onlinePlay' }, ...EXPERIMENTAL_SWITCHES];

/** Whether the GM switched the feature on; off wherever Atlas' settings cannot be reached. */
export function experimentalFeatureOn(app: App | undefined, id: ExperimentalFeatureId): boolean {
  return SettingsService.forApp(app)?.get('experimental')[id] === true;
}
