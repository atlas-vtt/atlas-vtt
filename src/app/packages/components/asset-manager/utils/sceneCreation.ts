import type { MapAsset } from '../types';
import type { CreateScenePrefill } from '../hooks/useAssetCrud';

/** Background, name, and tags of a new scene built on a map. */
export function scenePrefillFromMap(map: MapAsset): CreateScenePrefill {
  return {
    backgroundPath: map.mapFilePath,
    defaultName: map.name,
    ...(map.tags && map.tags.length > 0 && { defaultTags: map.tags }),
  };
}
