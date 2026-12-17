import type { GmMessage, MoveRefusedReason, PlayerTurn } from '../protocol/index.ts';
import { mapTokens, sceneTokens } from '../../tokens/offMap';
import { playable } from './atlasView.ts';
import { checkTurn, MoveRate, refusalReason, type ActContext } from './moveCheck.ts';
import type { MoveState, MoveStore } from './playerMoves.ts';
import { sharedRotation } from './scenePicture.ts';

export interface PlayerTurnPorts {
  /** The shared scene, the token list of the picture player `from` sees and the owners, as they are now. */
  context(from: string): Omit<ActContext, 'tokens'>;
  /** Whether the GM is pressing or dragging tokens (`PlayerDrags.gmHolds`). */
  gmHolds(state: MoveState): boolean;
  /** The player whose drag holds a token (by GM token id), or undefined while no player drags it. */
  draggerOf(tokenId: string): string | undefined;
  send(body: GmMessage, to: string): void;
  now(): number;
}

/**
 * Players' turns of their own tokens: a token looks the way its player sent, when they may act on
 * it (`checkTurn`, a rate per player of its own), as the GM's own write and one undo step per turn.
 * Everyone sees it through the token list. While the GM holds tokens (a write would join the GM's
 * drag in one undo step) or a player's drag holds that token the turn is refused, never kept for
 * later: the page shows the token as the GM has it again. A turn to the way the token already looks
 * changes nothing and is not refused.
 */
export class PlayerTurns {
  private readonly store: MoveStore;
  private readonly ports: PlayerTurnPorts;
  private readonly rate = new MoveRate();

  constructor(store: MoveStore, ports: PlayerTurnPorts) {
    this.store = store;
    this.ports = ports;
  }

  receive(from: string, turn: PlayerTurn): void {
    const state = this.store.getState();
    if (!this.rate.take(from, this.ports.now()) || !playable(state)) return this.refuse(from, turn);
    const tokens = mapTokens(state.objects);
    const verdict = checkTurn(from, turn, { ...this.ports.context(from), tokens });
    if (!verdict.ok) return this.refuse(from, turn, refusalReason(verdict));
    const { tokenId, rotation } = verdict;
    if (sharedRotation(tokens[tokenId]?.rotation) === rotation) return;
    if (this.ports.gmHolds(state) || this.ports.draggerOf(tokenId) !== undefined) return this.refuse(from, turn);
    this.store.setState((draft) => {
      const token = sceneTokens(draft.objects)[tokenId];
      if (token !== undefined) token.rotation = rotation;
    });
  }

  /** Tells the sender the turn was not taken: `turn` where the token may move only on its turn and `paused` while the GM paused play; every other refusal names no reason. */
  private refuse(from: string, turn: PlayerTurn, reason?: MoveRefusedReason): void {
    this.ports.send({ t: 'turn-refused', scene: turn.scene, id: turn.id, ...(reason ? { reason } : {}) }, from);
  }
}
