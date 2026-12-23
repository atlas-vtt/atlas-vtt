import type { Plugin } from 'obsidian';
import type { SettingsService } from '../services/SettingsService';
import { registerDiceLookSync } from './diceLookSync';
import { registerTokenRingStyleSync } from './tokenRingStyleSync';

/** Keeps what lies on the table, the dice and the tokens' rings, as the GM chose it in Atlas' settings. */
export function registerPieceLookSync(plugin: Plugin, settings: SettingsService): void {
  registerDiceLookSync(plugin, settings);
  registerTokenRingStyleSync(plugin, settings);
}
