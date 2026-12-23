import type { Plugin } from 'obsidian';
import { dataUrlToArrayBuffer } from '../audio/dataUrl';
import { inEveryDocument } from '../platform/atlasDocuments';
import { AssetService } from '../services/AssetService';
import { RingLibrary } from '../services/rings/RingLibrary';
import type { SettingsService } from '../services/SettingsService';
import { TokenLookResolver } from '../services/tokenLooks/TokenLookResolver';
import { IRON_RING_ID } from '../tokenLooks/builtInRings';
import { installLookSource, lookSource, onDefaultRingChange } from '../tokenLooks/lookSource';
import { runInBackground } from '../utils/backgroundTask';
import './chosen-token-rings.scss';

/** On `body` while the default ring is not the iron one `token-portrait.scss` draws (`chosen-token-rings.scss`). */
export const CHOSEN_RINGS_CLASS = 'atlas-chosen-token-rings';
const CHOSEN_RING_PROPERTY = '--atlas-chosen-ring-image';

/** An address for a stylesheet: a data URI as a blob, which every portrait would otherwise parse again (#137). */
function stylesheetAddress(picture: string): string {
  if (!picture.startsWith('data:')) return picture;
  return URL.createObjectURL(new Blob([dataUrlToArrayBuffer(picture)], { type: 'image/avif' }));
}

/**
 * The looks of the GM's tokens: the ring library and the resolver every drawer asks (`lookSource`), over the
 * library tokens and the default ring setting.
 */
export function registerTokenLooks(plugin: Plugin, settings: SettingsService): void {
  const { app } = plugin;
  const rings = RingLibrary.forApp(app);
  const assets = AssetService.getInstance(app);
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
  runInBackground(rings.load(), 'Reading the rings');
  registerDefaultRingPortraits(plugin);
}

/** Every window's portraits take the default ring's picture from `body`, where it is another than iron. */
function registerDefaultRingPortraits(plugin: Plugin): void {
  const documents = new Set<Document>();
  const addresses = new Map<string, string>();
  const addressOf = (picture: string): string => {
    const address = addresses.get(picture) ?? stylesheetAddress(picture);
    addresses.set(picture, address);
    return address;
  };
  const apply = (doc: Document): void => {
    const ring = lookSource.defaultRing();
    const picture = ring && ring.id !== IRON_RING_ID ? lookSource.pictureUrl(ring.picture) : null;
    if (picture) doc.body.style.setProperty(CHOSEN_RING_PROPERTY, `url("${addressOf(picture)}")`);
    doc.body.toggleClass(CHOSEN_RINGS_CLASS, picture !== null);
  };
  inEveryDocument(plugin, (doc) => {
    documents.add(doc);
    apply(doc);
    return () => {
      documents.delete(doc);
      doc.body.removeClass(CHOSEN_RINGS_CLASS);
      doc.body.style.removeProperty(CHOSEN_RING_PROPERTY);
    };
  });
  plugin.register(onDefaultRingChange(() => {
    for (const doc of documents) apply(doc);
  }));
  plugin.register(() => {
    for (const address of addresses.values()) if (address.startsWith('blob:')) URL.revokeObjectURL(address);
  });
}
