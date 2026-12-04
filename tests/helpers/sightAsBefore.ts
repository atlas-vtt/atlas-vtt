import { isDeepStrictEqual } from 'node:util';
import type { Sight, SightRegion } from '../../src/app/vision/sight';
import type { VisionCone } from '../../src/app/vision/visionCone';

/** Each token's cone, by the sources of the rules compared with: the earlier rules' own, not the code under test's. */
export function conesOf(sources: readonly { tokenId: string; cone?: VisionCone }[]): ReadonlyMap<string, VisionCone> {
  return new Map(sources.flatMap(({ tokenId, cone }) => (cone ? [[tokenId, cone] as const] : [])));
}

/**
 * `now` as the sight rules handed it on before a polygon of the eyes named the cone it was clipped
 * to (`SightRegion.clippedBy`, which only the picture reads). The field is taken off only where it
 * is the cone `cones` gives the region's token, on a polygon of a sense of the eyes, so a region
 * that names another cone, or names one where it should not, still differs.
 */
export function sightAsBefore(now: Sight, cones: ReadonlyMap<string, VisionCone>): Sight {
  if (now.all || !now.regions.some((region) => asBefore(region, cones) !== region)) return now;
  return { ...now, regions: now.regions.map((region) => asBefore(region, cones)) };
}

function asBefore(region: SightRegion, cones: ReadonlyMap<string, VisionCone>): SightRegion {
  const cone = cones.get(region.tokenId);
  if (!region.clippedBy || !region.polygon || region.sense.worksWhileBlinded || !cone || !isDeepStrictEqual(region.clippedBy, cone)) return region;
  const { clippedBy: _clippedBy, ...rest } = region;
  return rest;
}
