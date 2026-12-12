import type { App } from 'obsidian';
import { SettingsService } from '../services/SettingsService';

/** A feature still in testing that the GM can switch on in the palette or settings tab. */
export interface ExperimentalSwitch {
  readonly id: ExperimentalFeatureId;
  readonly label: string;
  readonly hint: string;
}

/**
 * Features the GM switches on in the command palette's Experimental features page or in Atlas'
 * settings tab. All are off until then, and the choice is stored in Atlas' settings
 * (`AtlasSettings.experimental`) under the feature's id, so never rename one.
 */
export const EXPERIMENTAL_SWITCHES: readonly ExperimentalSwitch[] = [];

const GRADUATED_IDS = ['statblockEditor', 'onlinePlay', 'roomBucket'] as const;

export type ExperimentalFeatureId = (typeof GRADUATED_IDS)[number];

/**
 * Every id a switch was stored under: the switches', and those of features that are no longer
 * experimental (`statblockEditor` for statblock templates, `onlinePlay`, `roomBucket`). A GM's
 * `data.json` may still hold such a switch; nothing reads it, and no other feature may take the id.
 */
export const EXPERIMENTAL_FEATURES: readonly { id: string }[] = [
  ...GRADUATED_IDS.map((id) => ({ id })),
  ...EXPERIMENTAL_SWITCHES,
];

/** Whether the GM switched the feature on; off wherever Atlas' settings cannot be reached. */
export function experimentalFeatureOn(app: App | undefined, id: ExperimentalFeatureId): boolean {
  return SettingsService.forApp(app)?.get('experimental')[id] === true;
}
