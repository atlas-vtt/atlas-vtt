import type { SceneStore } from './atlasView.ts';
import type { KnownPlayer } from './ownership.ts';

/** Who plays which token of a map tab, and the way to change it, for the token's own menu. */
export interface TokenOwners {
  /** The players of the running table's campaign: those at the table first, then by name. */
  players(): readonly KnownPlayer[];
  /** The player a token of `store`'s scene was given to; undefined for none. */
  ownerOf(store: Pick<SceneStore, 'getState'>, tokenId: string): string | undefined;
  /** Gives tokens of `store`'s scene to a player, or takes them back from whoever has them (null). */
  give(store: SceneStore, tokenIds: readonly string[], playerId: string | null): void;
}

let current: (() => TokenOwners | null) | null = null;

/** Names who answers for the tokens' players: online play, which answers null while no table runs. */
export function setTokenOwners(next: (() => TokenOwners | null) | null): void {
  current = next;
}

/** The running table's token owners, or null while none runs. */
export const tokenOwners = (): TokenOwners | null => current?.() ?? null;
