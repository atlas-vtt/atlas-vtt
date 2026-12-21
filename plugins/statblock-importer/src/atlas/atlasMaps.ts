import { callOf, isRecord, isString } from './apiShape';

/**
 * Atlas's library maps API (feature-detected under API 0.3): creates a map asset in a collection and optionally a
 * scene on it. Returns `null` on older Atlas builds that do not expose `libraryMaps`.
 */

export interface NewMap {
  readonly collectionId: string;
  readonly name: string;
  /** The map's image bytes (PNG, WebP, JPEG, GIF or BMP). */
  readonly image: ArrayBuffer;
  readonly tags?: readonly string[];
  /** Also creates an empty scene on this map in the same collection. */
  readonly createScene?: boolean;
}

export interface CreatedMap {
  readonly id: string;
  readonly mapFilePath: string;
  readonly sceneId?: string;
  readonly scenePath?: string;
}

export interface AtlasMaps {
  readonly create: (map: NewMap) => Promise<CreatedMap>;
}

function createdMapOf(value: unknown): CreatedMap {
  if (!isRecord(value) || !isString(value.id) || !isString(value.mapFilePath)) throw new Error('Atlas made no map.');
  const { sceneId, scenePath } = value;
  if (sceneId !== undefined && !isString(sceneId)) throw new Error('Atlas returned an invalid scene id.');
  if (scenePath !== undefined && !isString(scenePath)) throw new Error('Atlas returned an invalid scene path.');
  return {
    id: value.id,
    mapFilePath: value.mapFilePath,
    ...(sceneId !== undefined && { sceneId }),
    ...(scenePath !== undefined && { scenePath }),
  };
}

/** Atlas's library maps API; `null` where Atlas does not offer it. */
export function libraryMapsOf(api: Record<string, unknown>): AtlasMaps | null {
  const create = callOf(api.libraryMaps, 'create');
  return create ? { create: async (map) => createdMapOf(await create(map)) } : null;
}
