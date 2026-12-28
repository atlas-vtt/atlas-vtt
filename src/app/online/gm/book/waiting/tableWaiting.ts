import type { Timers } from '../../companionTimers.ts';
import type { WaitingRoutes } from '../../savedBooks/waitingRoutes.ts';
import type { BookShare } from '../BookShare.ts';
import type { BookShelf } from '../BookShelf.ts';
import { WaitingEdits } from './WaitingEdits.ts';

export interface TableWaitingPorts {
  readonly timers: Timers;
  readonly shelf: BookShelf;
  readonly routes: WaitingRoutes;
  /** The running table, as the server knows it (`CollectWaitingRequest.table`). */
  readonly table: string;
  /** The campaign's players, at the table or not. */
  players(): readonly { readonly id: string; readonly online: boolean }[];
}

/**
 * What a player who is away would be shown of their statblock counts as sent to them: what waited for them was
 * made on it, in the saved book, and their edits of it are checked against it as against what a page was sent.
 */
function showAway(share: BookShare, player: string): void {
  const character = share.characters.of(player);
  const drawn = share.rests.withRest(character, share.statblocks.of(character));
  if (character !== null && character.statblockPath !== null && drawn !== undefined) share.statblocks.sent(player, character, drawn);
}

/** What waited on the server for the players of a running table, made through its books as their own writes, while their writes over the socket wait for it. */
export function tableWaiting(share: BookShare, ports: TableWaitingPorts): WaitingEdits {
  const { timers, routes, table } = ports;
  const known = (player: string): { readonly online: boolean } | undefined => ports.players().find(({ id }) => id === player);
  const waiting = new WaitingEdits({
    now: () => timers.now(), setTimer: (run, ms) => timers.setTimer(run, ms), clearTimer: (timer) => timers.clearTimer(timer),
    isPlayer: (player) => known(player) !== undefined,
    whenReady: (run) => share.writes.whenReady(run),
    write: (player, edit, done) => {
      if (known(player)?.online !== true) showAway(share, player);
      share.writes.waiting(player, edit, done);
    },
    written: () => ports.shelf.written(),
    collect: () => routes.collect({ table }),
    settle: (player, settled) => routes.settle({ table, player, settled }),
    released: () => share.update(),
  });
  share.writes.holdWhile((player) => waiting.held(player));
  return waiting;
}
