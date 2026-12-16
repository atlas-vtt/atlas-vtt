import type { AssetMetadata, EncounterTokenRef } from '../AssetService';
import { originalOfCopy } from '../library/recordHolders';

const copiedKey = (collection: string, original: string): string => `${collection}\n${original}`;

/**
 * Points the encounters and player groups of a collection folder copied outside Atlas at the
 * copy's own tokens. Its token files come in as records of their own under copy ids (`copyId`),
 * once they stood beside the original's, while its group files are taken in at once and keep the
 * original's token ids; left so, deleting the original would take them out of the copy. A token
 * of another collection that the group's collection holds a copy of stands for that copy, in the
 * reference and in the token state saved with it; any other stays. Worked out from the index
 * alone, so every device makes the same change, to a copy taken in before this ran too; no edit
 * of the GM's, so `modifiedAt` stays.
 */
export function followCopiedTokens(metadata: AssetMetadata): boolean {
  const copies = new Map<string, string>();
  for (const asset of Object.values(metadata.assets)) {
    const original = asset.type === 'token' ? originalOfCopy(asset.id) : asset.id;
    if (original !== asset.id) copies.set(copiedKey(asset.collection, original), asset.id);
  }
  if (copies.size === 0) return false;

  let changed = false;
  for (const group of Object.values(metadata.assets)) {
    if (group.type !== 'encounter' && group.type !== 'player') continue;
    const copyOf = (id: string | undefined): string | undefined =>
      id === undefined || metadata.assets[id]?.collection === group.collection ? undefined : copies.get(copiedKey(group.collection, id));
    for (const list of [group.tokens, group.data?.tokens]) {
      if (!Array.isArray(list)) continue;
      list.forEach((entry, index) => {
        // A damaged group may hold an entry that is no reference.
        if (typeof entry !== 'object' || entry === null) return;
        const ref: EncounterTokenRef = entry;
        const id = copyOf(ref.id);
        const assetId = copyOf(ref.state?.assetId);
        if (!id && !assetId) return;
        list[index] = { ...ref, ...(id && { id }), ...(assetId && ref.state && { state: { ...ref.state, assetId } }) };
        changed = true;
      });
    }
  }
  return changed;
}
