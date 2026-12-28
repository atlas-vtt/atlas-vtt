import type { Plugin } from 'obsidian';
import type { SettingsService } from '../services/SettingsService';
import { registerDiceLookSync } from './diceLookSync';
import { registerTokenLooks } from './tokenLooksSync';

/** Keeps what lies on the table, the dice and the tokens' looks, as the GM chose it in Atlas' settings and library. */
export function registerPieceLookSync(plugin: Plugin, settings: SettingsService): void {
  registerDiceLookSync(plugin, settings);
  registerTokenLooks(plugin, settings);
}
