import type { Plugin } from 'obsidian';
import { dataUrlToArrayBuffer } from '../audio/dataUrl';
import { setTokenRingStyle, TOKEN_RING_PICTURES } from '../pixi/token-renderer/tokenRingStyle';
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
  let woodPicture: string | null = null;
  const apply = (doc: Document): void => {
    const wood = settings.get('tokenRing') === 'wood';
    if (wood) {
      woodPicture ??= stylesheetAddress(TOKEN_RING_PICTURES.wood);
      doc.body.style.setProperty(WOOD_RING_PROPERTY, `url("${woodPicture}")`);
    }
    doc.body.toggleClass(WOOD_RINGS_CLASS, wood);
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
  plugin.register(() => { if (woodPicture?.startsWith('blob:')) URL.revokeObjectURL(woodPicture); });
}
