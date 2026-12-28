import type { PlayerFollow } from '../protocol/index.ts';
import { mapTokens, sceneTokens } from '../../tokens/offMap';
import { mayFollow } from '../../tokens/followers';
import { playable } from './atlasView.ts';
import { MoveRate, type MoveContext } from './moveCheck.ts';
import type { MoveStore } from './playerMoves.ts';
import type { WriteLane } from './waitingWrites.ts';

export interface PlayerFollowPorts {
  /** The shared scene, the token list of the picture player `from` sees and the owners, as they are now. */
  context(from: string): Omit<MoveContext, 'tokens'>;
  /** Whether players know a token as one of theirs (a player token, or one a player was given). */
  playerToken(tokenId: string): boolean;
  now(): number;
  /** Where it is written, or waits while an undo step is open. */
  readonly writes: WriteLane;
}

/**
 * Players' word that a token of theirs follows another, or no longer: written as the GM's own, one
 * undo step, where the token is the sender's and both stand in the list they see. It follows a
 * player token only, and never one that follows it. Nothing is taken while the GM paused play; while
 * a gesture has an undo step open it waits (`WaitingWrites`). What is not taken changes nothing: the
 * page shows what the token list says.
 */
export class PlayerFollows {
  private readonly rate = new MoveRate();

  constructor(private readonly store: MoveStore, private readonly ports: PlayerFollowPorts) {}

  receive(from: string, message: PlayerFollow): void {
    if (this.rate.take(from, this.ports.now())) this.ports.writes.take({ from, write: () => this.write(from, message) });
  }

  private write(from: string, { scene, id, leader }: PlayerFollow): void {
    const state = this.store.getState();
    const context = this.ports.context(from);
    if (!playable(state) || context.scene !== scene) return;
    const tokenId = context.listedToken(id);
    const leaderId = leader === null ? undefined : context.listedToken(leader);
    if (tokenId === undefined || context.ownerOf(tokenId) !== from || context.paused?.() === true) return;
    if (leader !== null && (leaderId === undefined || !this.ports.playerToken(leaderId) || !mayFollow(mapTokens(state.objects), tokenId, leaderId))) return;
    if (mapTokens(state.objects)[tokenId]?.follows === leaderId) return;
    this.store.setState((draft) => {
      const token = sceneTokens(draft.objects)[tokenId];
      if (token === undefined) return;
      if (leaderId === undefined) delete token.follows;
      else token.follows = leaderId;
    });
  }
}
