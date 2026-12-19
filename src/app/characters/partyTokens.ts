import type { TokenEntity } from '../types';
import { isPlayersToken } from './playerTokens';

/**
 * Whether the token is one of the party's, which committed fog never takes from the players: not hidden,
 * and known as a player's (a player character of the library, a token a campaign's player was given) or
 * put on the players' side by the GM. It stays in their picture and theirs to move under fog, marked by a
 * ring above it (`FoggedPartyRings`). Vision alone makes no token the party's here, though `sideOf` counts
 * it: GMs switch it on for creatures too, and fog is the GM's word on what the players do not see, so it
 * fails closed. The GM hides a token to take it from the players.
 */
export function fogSparesToken(token: TokenEntity): boolean {
  return token.isHidden !== true && (token.side === 'players' || isPlayersToken(token));
}
