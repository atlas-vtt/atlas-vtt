import type { App } from 'obsidian';
import { lookPictures } from '../../tokenLooks/lookPictures';
import type { Asset, AssetService, TokenAsset } from '../AssetService';
import type { WhatGoes } from '../assetDelete';
import { CollectionReferenceCollector } from '../collectionBundle/collectionReferences';

const isToken = (asset: Asset): asset is TokenAsset => asset.type === 'token';

/**
 * Which pictures of the deleted tokens' looks something that stays still shows, so a delete leaves
 * them: the looks of deleted tokens whose placed tokens stay (another token keeps their art, and they
 * take the look on, `keepLooksOfDeleted`), and what scenes, their snapshots and encounters that stay
 * show, read with the library as it is once the tokens are gone. Tokens that stay keep theirs
 * through `keptArt`. A scene that cannot be read may show any of them, so then all stay.
 */
export async function lookPicturesInUse(
  app: App,
  assetService: AssetService,
  { records, remaining, keptArt }: Pick<WhatGoes, 'records' | 'remaining' | 'keptArt'>,
): Promise<(path: string) => boolean> {
  const deleted = records.filter(isToken).filter((token) => lookPictures(token.look).length > 0);
  if (deleted.length === 0) return () => false;
  const kept = new Set(deleted.filter((token) => keptArt.has(token.imagePath)).flatMap((token) => lookPictures(token.look)));
  const users = remaining.filter((asset) => asset.type === 'scene' || asset.type === 'encounter');
  try {
    const { files, unreadScenes } = await new CollectionReferenceCollector(app, assetService, remaining.filter(isToken)).collect(users);
    if (unreadScenes.length > 0) {
      console.warn('[AssetService] Keeping the deleted tokens\' look pictures: scenes that cannot be read may show them:', unreadScenes.map((scene) => scene.name));
      return () => true;
    }
    const used = new Set(files.map((file) => file.vaultPath));
    return (path) => kept.has(path) || used.has(path);
  } catch (error) {
    console.error('[AssetService] Could not tell whether the deleted tokens\' look pictures are still shown; keeping them:', error);
    return () => true;
  }
}
