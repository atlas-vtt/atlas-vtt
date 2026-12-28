import { PartySync } from '../../../../campaigns/partyValues/PartySync';
import type { ResourceWrites } from '../resourceWrites.ts';
import { gatedStatblocks } from '../statblockGate.ts';
import { isStatblockEdit } from '../statblockShare.ts';
import type { TableBookPorts } from '../tableBook.ts';
import type { Timers } from '../../companionTimers.ts';
import type { WaitingRoutes } from '../../savedBooks/waitingRoutes.ts';
import type { BookShare } from '../BookShare.ts';
import type { BookShelf } from '../BookShelf.ts';
import type { ToldCount } from '../toldCount.ts';
import { WaitingEdits } from './WaitingEdits.ts';

export interface TableWaitingPorts extends Pick<TableBookPorts, 'app' | 'tokenWrites' | 'scene'> {
  readonly timers: Timers;
  readonly shelf: BookShelf;
  readonly routes: WaitingRoutes;
  /** How new what each player was told of their book is. */
  readonly told: ToldCount;
  /** While a player's writes are made, their page is told nothing of their book but answers (`WaitingEditsPorts.hold`). */
  hold(player: string, held: boolean): void;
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

/** What waited on the server for the players of a running table, made through its books as their own writes. */
export function tableWaiting(share: BookShare, ports: TableWaitingPorts): WaitingEdits {
  const { timers, routes, table, told } = ports;
  const known = (player: string): { readonly online: boolean } | undefined => ports.players().find(({ id }) => id === player);
  const notes = new Set<string>();
  const scenes = new Set<ResourceWrites>();
  let values: PartySync | undefined;
  return new WaitingEdits({
    now: () => timers.now(), setTimer: (run, ms) => timers.setTimer(run, ms), clearTimer: (timer) => timers.clearTimer(timer),
    isPlayer: (player) => known(player) !== undefined,
    whenReady: (run) => share.writes.whenReady(run),
    write: (player, edit, done) => {
      if (known(player)?.online !== true) showAway(share, player);
      const character = share.characters.of(player);
      const resource = edit.t === 'book-resource';
      const note = resource ? edit.max !== undefined : typeof edit.t === 'string' && isStatblockEdit({ t: edit.t });
      const scene = resource && character && ports.scene()?.tokens[character.tokenId] ? ports.tokenWrites() : null;
      share.writes.waiting(player, edit, (outcome) => {
        if (outcome === 'taken' && character) {
          if (resource) {
            // Start before the book's timer. A long batch can outlast the character file's own timer too.
            values ??= PartySync.forApp(ports.app);
            values?.startSave();
            if (scene) scenes.add(scene);
          }
          if (note && character.statblockPath) notes.add(character.statblockPath);
        }
        done(outcome);
      });
    },
    at: (player) => told.next(player), above: (player, at) => told.above(player, at), sendAnew: (player) => share.sendAnew(player), hold: (player, held) => ports.hold(player, held),
    written: async () => {
      await Promise.all([
        values?.written(),
        ...[...scenes].map((scene) => scene.written()),
        ...[...notes].map((path) => gatedStatblocks.save?.(path)),
      ]);
      values = undefined;
      scenes.clear();
      notes.clear();
      await ports.shelf.written();
    },
    collect: () => routes.collect({ table }),
    settle: (player, at, settled) => routes.settle({ table, player, at, settled }),
  });
}
