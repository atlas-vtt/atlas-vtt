import type { Plugin } from 'obsidian';
import { AssetService } from '../services/AssetService';
import { RingLibrary } from '../services/rings/RingLibrary';
import { picturesLooksShow } from '../services/tokenLooks/picturesLooksShow';
import type { SettingsService } from '../services/SettingsService';
import { TokenLookResolver } from '../services/tokenLooks/TokenLookResolver';
import { installLookSource } from '../tokenLooks/lookSource';
import { releasePortraitPictures } from '../tokenLooks/portraitLook';
import { runInBackground } from '../utils/backgroundTask';

/**
 * The looks of the GM's tokens: the ring library and the resolver every drawer asks (`lookSource`), over the
 * library tokens and the default ring setting.
 */
export function registerTokenLooks(plugin: Plugin, settings: SettingsService): void {
  const { app } = plugin;
  const rings = RingLibrary.forApp(app);
  const assets = AssetService.getInstance(app);
  rings.keepWhatLooksShow((paths) => picturesLooksShow(app, assets, paths));
  const resolver = new TokenLookResolver({
    libraryTokens: () => assets.loadedTokenAssets(),
    onLibraryChange: (listener) => assets.onIndexChanged(listener),
    ring: (id) => rings.get(id)?.shown ?? null,
    onRingsChange: (listener) => rings.onChange(listener),
    defaultRing: () => settings.get('tokenRing'),
    onDefaultRingChange: (listener) => settings.onChange(listener),
    vaultUrl: (path) => {
      const file = app.vault.getFileByPath(path);
      return file ? app.vault.getResourcePath(file) : null;
    },
  });
  plugin.register(installLookSource(resolver));
  plugin.register(() => {
    resolver.destroy();
    rings.destroy();
  });
  plugin.register(releasePortraitPictures);
  runInBackground(rings.load(), 'Reading the rings');
}
