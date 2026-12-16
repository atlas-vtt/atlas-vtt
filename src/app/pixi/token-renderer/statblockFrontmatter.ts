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

/** What a link or an unlink reads once for every placed token of the art: the name its statblock gives them, and the library. */
export interface LinkNames {
  /** As a linked token is named (`statblockDisplayName`); null when the statblock can no longer be read or names nothing. */
  statblockName: string | null;
  library: readonly TokenAsset[];
  /** The collection a map belongs to, or null outside any. */
  collectionOf: (mapPath: string) => string | null;
}

/** The name a statblock gives the tokens linked to it (`statblockDisplayName`); null when it names nothing. */
export function statblockNameOf(statblock: StatblockFields): string | null {
  return statblockDisplayName(statblock.fields, statblock.meanings ?? NO_MEANINGS);
}

/**
 * The names of a link that knows no library token (a token just made from the statblock's art, one drawn
 * for the first time with linked art): every token takes the statblock's name.
 */
export function statblockOnlyNames(statblock: StatblockFields): LinkNames {
  return { statblockName: statblockNameOf(statblock), library: [], collectionOf: () => null };
}

/**
 * The library token a token on the map at `mapPath` was placed from, looked for in the map's own collection
 * first, so a token of a copied collection is named after its own library token.
 */
function placedFrom(token: PlacedTokenSource, names: LinkNames, mapPath: string | null): TokenAsset | null {
  const collectionId = mapPath === null ? null : names.collectionOf(mapPath);
  return libraryTokenOf(token, names.library.filter((asset) => asset.collection === collectionId)) ?? libraryTokenOf(token, names.library);
}

/**
 * The name a token on the map at `mapPath` takes when its art is linked: the statblock's while the token
 * has no name or still the name of the library token it was placed from, or no library token is known for
 * it. A name the GM gave stays (undefined), and so does every name when the statblock names nothing.
 */
export function statblockLinkName(token: PlacedTokenSource & { name?: string | undefined }, names: LinkNames, mapPath: string | null): string | undefined {
  if (names.statblockName === null) return undefined;
  if (!token.name) return names.statblockName;
  const own = placedFrom(token, names, mapPath);
  return own === null || own.name === token.name ? names.statblockName : undefined;
}

/**
 * What a placed token on the map at `mapPath` takes when its art is unlinked: every statblock-derived field
 * goes, user preferences stay. The name the statblock gave goes back to the name of the library token it was
 * placed from (`placedFrom`), so a statblock linked later never carries it on; a name the GM gave stays, and
 * so does the statblock's where no library token is known.
 */
export function statblockUnlinkUpdates(
  token: PlacedTokenSource & { name?: string },
  names: LinkNames | undefined,
  mapPath: string | null,
): typeof STATBLOCK_UNLINK_UPDATES & { name?: string } {
  if (!names || names.statblockName === null || token.name !== names.statblockName) return STATBLOCK_UNLINK_UPDATES;
  const own = placedFrom(token, names, mapPath);
  return own ? { ...STATBLOCK_UNLINK_UPDATES, name: own.name } : STATBLOCK_UNLINK_UPDATES;
}

/**
 * A freshly linked token starts every resource its statblock supplies. What it holds of
 * the others (`held`: hand-set hit points, the DM screen's quantities) stays. It takes
 * `name` (`statblockLinkName`); undefined keeps its own.
 */
export function buildStatblockLinkUpdates(
  statblock: StatblockFields,
  name: string | undefined,
  definitions: readonly ResourceDefinition[],
  held: ResourceHolder['resources'],
): StatblockLinkUpdates {
  const { fields } = statblock;
  const meanings = statblock.meanings ?? NO_MEANINGS;
  const updates: StatblockLinkUpdates = { resources: { ...held, ...startingResources(fields, definitions, meanings) } };

  if (name !== undefined) {
    updates.name = name;
  }

  const difficulty = difficultyLabel(fields, meanings);
  if (difficulty !== undefined) {
    updates.difficulty = difficulty;
  }

  return updates;
}
