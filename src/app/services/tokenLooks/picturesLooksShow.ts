import type { App } from 'obsidian';
import { picturesOfLooks } from '../../tokenLooks/lookPictures';
import type { Asset, AssetService, TokenAsset } from '../AssetService';
import { CollectionReferenceCollector } from '../collectionBundle/collectionReferences';

const isToken = (asset: Asset): asset is TokenAsset => asset.type === 'token';

/**
 * Which of `paths` a look names: a library token's, a placed token's on a scene or in its snapshots, an encounter's.
 * A look may name any picture of the vault, a ring's among them. All of them where a scene cannot be read, or the
 * library cannot be: that scene may show any.
 */
export async function picturesLooksShow(app: App, assetService: AssetService, paths: readonly string[]): Promise<ReadonlySet<string>> {
  if (paths.length === 0) return new Set();
  try {
    const assets = await assetService.getAssets();
    const tokens = assets.filter(isToken);
    const users = assets.filter((asset) => asset.type === 'scene' || asset.type === 'encounter');
    const { files, unreadScenes } = await new CollectionReferenceCollector(app, assetService, tokens).collect(users);
    if (unreadScenes.length > 0) return new Set(paths);
    const shown = picturesOfLooks(tokens);
    for (const file of files) shown.add(file.vaultPath);
    return new Set(paths.filter((path) => shown.has(path)));
  } catch (error) {
    console.error('[TokenLook] Could not tell whether a look shows a picture; keeping it:', error);
    return new Set(paths);
  }
}
