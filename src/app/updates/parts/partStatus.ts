import type { ApiVersion } from '../../api/apiTypes';
import { compareVersions, isNewerRelease, isReleaseVersion } from '../../changelog/version';

/**
 * Where a part (Atlas, or a companion that signed in) stands, by precedence: a companion that needs a newer API than
 * this Atlas offers; a newer release published; installed above what this device acknowledged; everything else.
 */
export type PartStatus = 'needsAtlas' | 'waiting' | 'updated' | 'current';

export interface PartFacts {
  readonly installed: string;
  /** The release the last look found published, or null where none was found. */
  readonly published: string | null;
  /** The newest version acknowledged on this device; null where none was ever recorded. */
  readonly acknowledged: string | null;
  /** The oldest API a companion works with; null for Atlas. */
  readonly needsApi: ApiVersion | null;
}

export function needsNewerApi(needs: ApiVersion, offered: ApiVersion): boolean {
  return needs.major !== offered.major ? needs.major > offered.major : needs.minor > offered.minor;
}

/** A beta build is never `updated`: it neither announces nor is recorded, so the release it precedes still is. */
export function partStatus(facts: PartFacts, offered: ApiVersion): PartStatus {
  if (facts.needsApi && needsNewerApi(facts.needsApi, offered)) return 'needsAtlas';
  if (facts.published !== null && isNewerRelease(facts.published, facts.installed)) return 'waiting';
  if (isReleaseVersion(facts.installed) && (facts.acknowledged === null || compareVersions(facts.installed, facts.acknowledged) > 0)) return 'updated';
  return 'current';
}
