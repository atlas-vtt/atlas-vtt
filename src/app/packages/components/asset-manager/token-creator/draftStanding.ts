import type { App } from 'obsidian';
import { storedRegistrations } from '../../../../services/assetRegistrationRecovery';
import type { Asset, AssetService, MapAsset, TokenAsset } from '../../../../services/AssetService';
import type { DraftStanding, UnsettledPreview } from './creatorDraft';

function recordsByArt(assets: readonly Asset[]): Map<string, TokenAsset | MapAsset> {
  return new Map(assets.flatMap((asset): [string, TokenAsset | MapAsset][] => (
    asset.type === 'token' ? [[asset.imagePath, asset]] : asset.type === 'map' ? [[asset.mapFilePath, asset]] : []
  )));
}

/** Where each preview of `waiting` stands, as the library in memory and on disk tells; every one is `unknown` while the library cannot be read. */
export async function standingsOf(app: App | null, library: AssetService | null, waiting: readonly UnsettledPreview[]): Promise<ReadonlyMap<UnsettledPreview, DraftStanding>> {
  const assets = app && library
    ? await library.getAssets().catch((error: unknown) => { console.error('[TokenCreator] Could not read the library to settle the draft:', error); return null; })
    : null;
  if (!app || !assets) return new Map(waiting.map(preview => [preview, 'unknown']));
  const byArt = recordsByArt(assets);
  const named = waiting.flatMap(preview => byArt.get(preview.art) ?? []);
  const stored = await storedRegistrations(app, named);
  return new Map(waiting.map((preview): [UnsettledPreview, DraftStanding] => {
    const record = byArt.get(preview.art);
    return [preview, !record ? 'unregistered' : stored.has(record) ? 'stored' : 'unknown'];
  }));
}
