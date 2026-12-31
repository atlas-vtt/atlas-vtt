import type { AssetService } from './AssetService';
import type { TagGroup } from './tagGroups';

/** Registers each of `tags` in the collection; its name there by how it was given, trimmed and in the collection's own spelling. Empty ones are left out. */
export async function registeredTagNames(assets: Pick<AssetService, 'createTag'>, collectionId: string, group: TagGroup, tags: readonly string[]): Promise<ReadonlyMap<string, string>> {
  const names = new Map<string, string>();
  for (const tag of new Set(tags)) if (tag.trim()) names.set(tag, (await assets.createTag(collectionId, group, tag.trim())).name);
  return names;
}
