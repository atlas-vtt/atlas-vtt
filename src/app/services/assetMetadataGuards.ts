import { isRecord } from '../utils/guards';
import type { AssetMetadata, EncounterTokenRef } from './AssetService';
import { withReadLook } from '../tokenLooks/readLook';

/** Pre-collections metadata: a flat token index without `assets` or `collections`. */
export interface LegacyAssetMetadata {
  tokens: Record<string, unknown>;
}

export interface LegacyTokenRecord {
  name: string;
  imagePath: string;
  tags?: unknown;
  createdAt?: unknown;
  modifiedAt?: unknown;
}

/**
 * Trust boundary for assets-metadata.json: checks the containers the service
 * walks into, not every asset field.
 */
export function isAssetMetadata(value: unknown): value is AssetMetadata {
  return isRecord(value)
    && isRecord(value.assets)
    && isRecord(value.collections)
    && typeof value.version === 'number';
}

export function isLegacyAssetMetadata(value: unknown): value is LegacyAssetMetadata {
  return isRecord(value) && isRecord(value.tokens) && !('assets' in value);
}

export function isLegacyTokenRecord(value: unknown): value is LegacyTokenRecord {
  return isRecord(value) && typeof value.name === 'string' && typeof value.imagePath === 'string';
}

const named = (value: unknown): value is string => typeof value === 'string' && value !== '';

/**
 * Whether an entry of an encounter or player group can place a token: it names its art or a library
 * token, as `resolveTokenSource` needs one of them.
 */
function placesToken(value: unknown): value is Record<string, unknown> {
  return isRecord(value) && (named(value.imagePath) || named(value.id));
}

/** The entry as a reference, with what it lacks filled in; an entry without an id is counted by its art. */
function tokenRefOf(entry: Record<string, unknown>): EncounterTokenRef {
  const imagePath = typeof entry.imagePath === 'string' ? entry.imagePath : '';
  return { ...entry, id: named(entry.id) ? entry.id : imagePath, name: typeof entry.name === 'string' ? entry.name : '', imagePath };
}

/**
 * Token references of an encounter/player list in `file`: every entry that can place a token, in its
 * order. The others are left out and named once in the console.
 */
export function parseGroupTokenRefs(value: unknown, file: string): EncounterTokenRef[] {
  if (!Array.isArray(value)) return [];
  const refs = value.filter(placesToken).map(tokenRefOf);
  if (refs.length < value.length) console.warn(`[Atlas] ${file}: left out encounter entries that place no token`, value.filter((entry) => !placesToken(entry)));
  return refs;
}

/** `payload` with its `tokens`, where it has them, read by `parseGroupTokenRefs`. */
export function withTokenRefsIn(payload: Record<string, unknown>, file: string): Record<string, unknown> {
  return 'tokens' in payload ? { ...payload, tokens: parseGroupTokenRefs(payload.tokens, file) } : payload;
}

/**
 * `metadata` with only token references in its encounters and player groups, as a record file is
 * read: a cache written by an older version can hold an entry a hand edit put into the file, and an
 * encounter whose tokens it holds only in its data gets them as its own list.
 */
export function withGroupTokenRefs(metadata: AssetMetadata, file: string): AssetMetadata {
  for (const asset of Object.values(metadata.assets) as unknown[]) {
    if (!isRecord(asset) || (asset.type !== 'encounter' && asset.type !== 'player')) continue;
    const source = typeof asset.filePath === 'string' ? asset.filePath : file;
    const own = asset.tokens === undefined ? undefined : parseGroupTokenRefs(asset.tokens, source);
    const data = isRecord(asset.data) && 'tokens' in asset.data ? asset.data : null;
    if (data) data.tokens = own && JSON.stringify(data.tokens) === JSON.stringify(asset.tokens) ? own : parseGroupTokenRefs(data.tokens, source);
    asset.tokens = own ?? data?.tokens ?? [];
  }
  return metadata;
}

/** The index with every token's look read field by field (`withReadLook`), as a record file's is: a look the cache holds may be damaged or a newer Atlas's. */
export function withReadLooks(metadata: AssetMetadata): AssetMetadata {
  for (const [id, asset] of Object.entries(metadata.assets)) {
    if (asset.type === 'token') metadata.assets[id] = withReadLook(asset);
  }
  return metadata;
}
