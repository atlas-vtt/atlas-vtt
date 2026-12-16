/**
 * What a token takes from its statblock when it is linked or unlinked. The statblock is read
 * through the resolver (`TokenStatblockLinkService.readStatblockRecord`), so renamed keys and
 * a template's meanings count, as on closed maps.
 */

import { libraryTokenOf, type PlacedTokenSource } from '../../characters/playerCharacters';
import { difficultyLabel, statblockDisplayName } from '../../creatures/statblockRating';
import type { ResourceDefinition, ResourceHolder } from '../../resources/resourceTypes';
import type { StatblockFields } from '../../resources/statblockResourceSync';
import { startingResources } from '../../resources/statblockResourceValues';
import { NO_MEANINGS } from '../../statblocks/resolve/fieldMeanings';
import type { TokenAsset } from '../../services/AssetService';
import type { Character } from '../../types';

/**
 * Fields a token takes over when it is first linked to a statblock. Display
 * preferences such as `showNameplate` belong to the user and are not touched.
 */
export type StatblockLinkUpdates =
  Partial<Pick<Character, 'name' | 'difficulty' | 'resources'>>;

const STATBLOCK_UNLINK_UPDATES = {
  statblockPath: undefined,
  statblockName: undefined,
  resources: undefined,
  overriddenMax: undefined,
  difficulty: undefined,
} as const;

/** What an unlink reads once for every placed token of the art: the name its statblock gave them, and the library. */
export interface UnlinkedNames {
  /** Null when the statblock can no longer be read. */
  statblockName: string | null;
  library: readonly TokenAsset[];
}

/**
 * What a placed token takes when its art is unlinked: every statblock-derived field goes, user preferences
 * stay. The name the statblock gave goes back to the name of the library token it was placed from, so a
 * statblock linked later never carries it on; a name the GM gave stays, and so does the statblock's where no
 * library token is known.
 */
export function statblockUnlinkUpdates(
  token: PlacedTokenSource & { name?: string },
  names: UnlinkedNames | undefined,
): typeof STATBLOCK_UNLINK_UPDATES & { name?: string } {
  const own = names && token.name === names.statblockName ? libraryTokenOf(token, names.library)?.name : undefined;
  return own === undefined ? STATBLOCK_UNLINK_UPDATES : { ...STATBLOCK_UNLINK_UPDATES, name: own };
}

/**
 * A freshly linked token starts every resource its statblock supplies. What it holds of
 * the others (`held`: hand-set hit points, the DM screen's quantities) stays.
 */
export function buildStatblockLinkUpdates(
  statblock: StatblockFields,
  currentName: string | undefined,
  definitions: readonly ResourceDefinition[],
  held: ResourceHolder['resources'],
): StatblockLinkUpdates {
  const { fields } = statblock;
  const meanings = statblock.meanings ?? NO_MEANINGS;
  const updates: StatblockLinkUpdates = { resources: { ...held, ...startingResources(fields, definitions, meanings) } };

  const name = statblockDisplayName(fields, meanings) ?? currentName;
  if (name !== undefined) {
    updates.name = name;
  }

  const difficulty = difficultyLabel(fields, meanings);
  if (difficulty !== undefined) {
    updates.difficulty = difficulty;
  }

  return updates;
}
