import type { Plugin } from 'obsidian';
import { dataUrlToArrayBuffer } from '../audio/dataUrl';
import { setTokenRingStyle, TOKEN_RINGS, type TokenRingStyle } from '../pixi/token-renderer/tokenRingStyle';
import { inEveryDocument } from '../platform/atlasDocuments';
import type { SettingsService } from '../services/SettingsService';
import './wood-token-rings.scss';

/** On `body` while the tokens' rings are wooden (`wood-token-rings.scss`). */
export const WOOD_RINGS_CLASS = 'atlas-wood-token-rings';
const WOOD_RING_PROPERTY = '--atlas-wood-ring-image';

/** An address for a stylesheet: a data URI as a blob, which every portrait would otherwise parse again (#137). */
function stylesheetAddress(picture: string): string {
  if (!picture.startsWith('data:')) return picture;
  return URL.createObjectURL(new Blob([dataUrlToArrayBuffer(picture)], { type: 'image/avif' }));
}

/**
 * Keeps the tokens' rings of the kind in Atlas' settings: on the maps, and in every window's portraits, which take the
 * map's picture from `body`.
 */
export function registerTokenRingStyleSync(plugin: Plugin, settings: SettingsService): void {
  const documents = new Set<Document>();
  const addresses = new Map<TokenRingStyle, string>();
  const addressOf = (style: TokenRingStyle): string => {
    const address = addresses.get(style) ?? stylesheetAddress(TOKEN_RINGS[style].picture);
    addresses.set(style, address);
    return address;
  };
  const apply = (doc: Document): void => {
    const style = settings.get('tokenRing');
    const { wooden } = TOKEN_RINGS[style];
    if (wooden) doc.body.style.setProperty(WOOD_RING_PROPERTY, `url("${addressOf(style)}")`);
    doc.body.toggleClass(WOOD_RINGS_CLASS, wooden);
  };
  const applyAll = (): void => {
    setTokenRingStyle(settings.get('tokenRing'));
    for (const doc of documents) apply(doc);
  };
  inEveryDocument(plugin, (doc) => {
    documents.add(doc);
    apply(doc);
    return () => {
      documents.delete(doc);
      doc.body.removeClass(WOOD_RINGS_CLASS);
      doc.body.style.removeProperty(WOOD_RING_PROPERTY);
    };
  });
  applyAll();
  plugin.register(settings.onChange(applyAll));
  plugin.register(() => {
    for (const address of addresses.values()) if (address.startsWith('blob:')) URL.revokeObjectURL(address);
  });
}
