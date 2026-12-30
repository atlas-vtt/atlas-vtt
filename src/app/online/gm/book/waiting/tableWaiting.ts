import { normalizePath } from 'obsidian';
import { PartySync } from '../../../../campaigns/partyValues/PartySync';
import { CHARACTERS_FILE } from '../../../../campaigns/partyValues/charactersFile';
import { ownBookOf } from '../playerWritings.ts';
import { gatedStatblocks } from '../statblockGate.ts';
import { isStatblockEdit } from '../statblockShare.ts';
import type { TableBookPorts } from '../tableBook.ts';
import type { Timers } from '../../companionTimers.ts';
import type { WaitingRoutes } from '../../savedBooks/waitingRoutes.ts';
import type { BookShare } from '../BookShare.ts';
import { WaitingEdits } from './WaitingEdits.ts';

export interface TableWaitingPorts extends Pick<TableBookPorts, 'app' | 'tokenWrites' | 'scene' | 'shelf' | 'ownership'> {
  readonly timers: Timers;
  readonly routes: WaitingRoutes;
  /** The running table, as the server knows it (`CollectWaitingRequest.table`). */
  readonly table: string;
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
  const { timers, routes, table, shelf } = ports;
  const known = (player: string): { readonly online: boolean } | undefined => ports.ownership.list().find(({ id }) => id === player);
  return new WaitingEdits({
    now: () => timers.now(), setTimer: (run, ms) => timers.setTimer(run, ms), clearTimer: (timer) => timers.clearTimer(timer),
    isPlayer: (player) => known(player) !== undefined,
    whenReady: (run) => share.writes.whenReady(run),
    write: (player, edit, done) => {
      if (known(player)?.online !== true) showAway(share, player);
      const character = share.characters.of(player);
      const resource = edit.t === 'book-resource';
      const note = resource ? edit.max !== undefined : isStatblockEdit({ t: edit.t });
      const scene = resource ? ports.scene() : null;
      const writes = character && scene?.tokens[character.tokenId] ? ports.tokenWrites() : null;
      const path = character?.statblockPath;
      const file = note && path ? ports.app.vault.getFileByPath(normalizePath(path)) ?? path : null;
      share.writes.waiting(player, edit, (outcome) => {
        if (outcome === 'taken' && character) {
          const own = ownBookOf(player);
          shelf.together([own, character.key]);
          if (resource) {
            const values = PartySync.forApp(ports.app);
            if (values) shelf.beforeSave(own, CHARACTERS_FILE, () => values.written());
            if (scene && writes) shelf.beforeSave(own, scene.mapPath, () => writes.written(scene.mapPath));
          }
          if (file) shelf.beforeSave(own, file, async () => gatedStatblocks.save?.(file));
        }
        done(outcome);
      });
    },
    written: (player) => shelf.written(ownBookOf(player)),
    collect: () => routes.collect({ table }),
    settle: (player, settled) => routes.settle({ table, player, settled }),
  });
}
