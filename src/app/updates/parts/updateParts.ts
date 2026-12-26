import type { ApiVersion } from '../../api/apiTypes';
import type { ReleaseNote } from '../../changelog/types';
import type { Companion } from '../companions/CompanionRegistry';
import { partStatus, type PartStatus } from './partStatus';

export const ATLAS_ID = 'atlas-vtt';
export const ATLAS_REPOSITORY = 'atlas-vtt/atlas-vtt';
const ATLAS_NAME = 'Atlas VTT';

/** One entry of the updates window: Atlas, or a companion that signed in, with its one status. */
export interface UpdatePart {
  readonly id: string;
  readonly name: string;
  /** A community companion's author; null for Atlas and official companions. */
  readonly author: string | null;
  /** A data URL; null for Atlas's own icon, or a companion that gave none. */
  readonly icon: string | null;
  readonly repository: string;
  readonly installed: string;
  readonly published: string | null;
  readonly acknowledged: string | null;
  readonly needsApi: ApiVersion | null;
  readonly status: PartStatus;
  /** The notes the part brings along, newest first. */
  readonly notes: readonly ReleaseNote[];
}

export interface PartsInput {
  readonly atlas: { readonly installed: string; readonly notes: readonly ReleaseNote[] };
  readonly companions: readonly Companion[];
  /** By id, what the last look found published. */
  readonly published: ReadonlyMap<string, string>;
  /** By id, what this device acknowledged. */
  readonly acknowledged: ReadonlyMap<string, string>;
  readonly offeredApi: ApiVersion;
}

/** The sidebar's order of groups. */
export const GROUP_ORDER: readonly PartStatus[] = ['updated', 'waiting', 'needsAtlas', 'current'];

/**
 * Every part with its status, in the sidebar's order: by group, Atlas first in its group, then by name. A companion
 * seen for the first time counts as acknowledged at its installed version, so its first sight never announces.
 */
export function updateParts(input: PartsInput): UpdatePart[] {
  const { atlas, published, acknowledged, offeredApi } = input;
  const atlasFacts = { installed: atlas.installed, published: published.get(ATLAS_ID) ?? null, acknowledged: acknowledged.get(ATLAS_ID) ?? null, needsApi: null };
  const parts: UpdatePart[] = [{
    id: ATLAS_ID, name: ATLAS_NAME, author: null, icon: null, repository: ATLAS_REPOSITORY, notes: atlas.notes,
    ...atlasFacts, status: partStatus(atlasFacts, offeredApi),
  }];
  for (const companion of input.companions) {
    const facts = {
      installed: companion.installed,
      published: published.get(companion.id) ?? null,
      acknowledged: acknowledged.get(companion.id) ?? companion.installed,
      needsApi: companion.needsApi,
    };
    parts.push({
      id: companion.id, name: companion.name, author: companion.author, icon: companion.icon, repository: companion.repository,
      notes: companion.notes, ...facts, status: partStatus(facts, offeredApi),
    });
  }
  const rank = (part: UpdatePart): number => GROUP_ORDER.indexOf(part.status);
  return parts.sort((a, b) => rank(a) - rank(b) || Number(b.id === ATLAS_ID) - Number(a.id === ATLAS_ID) || a.name.localeCompare(b.name));
}

export interface PartGroup {
  readonly status: PartStatus;
  readonly parts: readonly UpdatePart[];
}

/** The parts by group, in the sidebar's order; groups without parts left out. */
export function partGroups(parts: readonly UpdatePart[]): PartGroup[] {
  return GROUP_ORDER.flatMap((status) => {
    const inGroup = parts.filter((part) => part.status === status);
    return inGroup.length > 0 ? [{ status, parts: inGroup }] : [];
  });
}
