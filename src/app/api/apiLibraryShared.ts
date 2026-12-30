import type { App } from 'obsidian';
import { headerOf } from '../imageProcessing/imageDimensions';
import { REFRESH_ASSETS } from '../services/assetEvents';
import type { AssetService } from '../services/AssetService';
import type { TagGroup } from '../services/tagGroups';
import { isArrayBuffer, isStringArray } from '../utils/guards';
import { apiError } from './apiError';

export const NO_COLLECTION = 'collectionId names no collection.';

/** Tells the asset manager and every other follower of the library that its assets changed. */
export const assetsChanged = (app: App): void => { app.workspace.trigger(REFRESH_ASSETS); };

export function nonEmpty(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

/** Art another plugin handed in, its bytes copied; throws for bytes of no image Atlas reads. */
export function readArt(call: string, image: unknown, name: string, field = 'image'): File {
  if (!isArrayBuffer(image)) throw apiError(call, `${field} is no ArrayBuffer.`);
  const bytes = image.slice(0);
  const format = headerOf(new DataView(bytes))?.format;
  if (!format) throw apiError(call, `${field} is no PNG, JPEG, WebP, GIF or BMP.`);
  return new File([bytes], `${name}.${format}`, { type: `image/${format}` });
}

/** The tags a plugin gives, left out where it gives none; throws for what is no list of texts. */
export function readTags(call: string, value: unknown): readonly string[] | undefined {
  if (value !== undefined && !isStringArray(value)) throw apiError(call, 'tags is no list of texts.');
  return value;
}

/** Tags as the asset creators give them: trimmed, none empty, registered in the collection, in its spelling, once each. */
export async function registeredTags(assets: AssetService, collectionId: string, group: TagGroup, tags: readonly string[]): Promise<string[]> {
  const names = new Set<string>();
  for (const tag of tags) if (tag.trim()) names.add((await assets.createTag(collectionId, group, tag.trim())).name);
  return [...names];
}

export async function requireCollection(call: string, assets: AssetService, collectionId: string): Promise<void> {
  if (!(await assets.getCollections()).some((collection) => collection.id === collectionId)) {
    throw apiError(call, `the library has no collection ${collectionId}.`);
  }
}
