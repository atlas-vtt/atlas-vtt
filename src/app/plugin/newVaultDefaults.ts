import type { SettingsService } from '../services/SettingsService';
import { SLIM_IRON_RING_ID } from '../tokenLooks/builtInRings';

/**
 * Stores what a vault Atlas never ran in starts with where that is not the preference's own default: tokens wear the
 * slim iron ring. A vault that has Atlas keeps reading the default (iron), which its tokens without a ring of their
 * own already wear. Settings that arrived before the library did (a sync under way) are another device's, and stay.
 */
export async function storeNewVaultDefaults(settings: SettingsService, existingInstallation: boolean): Promise<void> {
  if (existingInstallation || !settings.holdsNothing()) return;
  settings.set('tokenRing', SLIM_IRON_RING_ID);
  // At once: the next start finds a vault that has Atlas and would not store it any more.
  await settings.saveSettingsNow();
}
