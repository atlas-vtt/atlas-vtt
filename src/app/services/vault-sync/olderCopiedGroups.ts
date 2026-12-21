import type { Asset, AssetMetadata } from '../AssetService';
import { collectionFolderPath } from '../assetPaths';
import { copiedTokenIn, followCopiedSiblings } from '../library/recordHolders';
import { recoveredId, stemOf } from './recoveredIds';

/** Whether `original` is a group of the kind of `group` in another collection, whose file lies where `group`'s does in its folder. */
function isCopiedFrom(original: Asset | undefined, group: Asset): boolean {
  if (!original || original.type !== group.type || original.collection === group.collection || !original.filePath || !group.filePath) return false;
  const placeIn = (asset: Asset): string => asset.filePath!.slice(collectionFolderPath(asset.collection).length);
  return placeIn(original) === placeIn(group);
}

/**
 * Points the groups of a collection folder copied by an earlier Atlas at the copy's own tokens. That
 * Atlas adopted a copied group file as a recovered record before the library merge could take it in
 * as a copy, so the group kept the original's token ids. Proven from the index, never from how an id
 * looks: the group holds the id adoption gives the file it lies in, nobody has edited it since, its
 * file is named for a group of the same kind in another collection that lies at the same place in
 * that collection's folder, and its collection holds the token the merge took in as the copy of the
 * referenced token from that token's record file in this collection's folder. A reference without
 * such a copy stays. Every device makes the same change from the same index; no edit of the GM's, so
 * `modifiedAt` stays.
 */
export function repairOlderCopiedGroups(metadata: AssetMetadata): boolean {
  let changed = false;
  for (const group of Object.values(metadata.assets)) {
    if ((group.type !== 'encounter' && group.type !== 'player') || !group.filePath) continue;
    if (group.id !== recoveredId(group.type, group.filePath) || group.modifiedAt !== group.createdAt) continue;
    if (!isCopiedFrom(metadata.assets[stemOf(group.filePath)], group)) continue;
    const followed = followCopiedSiblings(group, (id) => copiedTokenIn(metadata.assets, group.collection, id));
    if (JSON.stringify(followed) === JSON.stringify(group)) continue;
    metadata.assets[group.id] = followed;
    changed = true;
  }
  return changed;
}
