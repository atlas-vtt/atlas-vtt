import type { App } from 'obsidian';
import type { DiceSet } from '../../../types/diceSetTypes';
import { diceSetOfCollection, mapDiceSet } from '../../../services/diceSets/collectionDiceSets';
import { mapRules } from '../../../services/mapRules';
import { randomHex } from '../../../utils/randomHex';
import type { BookShare } from '../book/BookShare.ts';
import { gatedStatblocks } from '../book/statblockGate.ts';
import type { TableLog } from '../log/TableLog.ts';
import type { Ownership } from '../ownership.ts';
import type { GmMessage } from '../../protocol/index.ts';
import { OffMapRolls } from './OffMapRolls.ts';

/** The dice of a table without a scene: the played campaign's, else those of the collection its characters come from. */
function campaignDice(app: App, collection: string | undefined): DiceSet {
  return mapRules(app, null).settings === null ? diceSetOfCollection(app, collection) : mapDiceSet(app, null);
}

/** The rolls of a running table while it shares no scene. */
export function tableOffMapRolls(app: App, table: { send(body: GmMessage, to?: string): void; now(): number; books(): BookShare; readonly log: Pick<TableLog, 'requestOf' | 'rolled'>; readonly ownership: Pick<Ownership, 'onlinePlayers'> }): OffMapRolls {
  return new OffMapRolls({
    send: (body, to) => table.send(body, to),
    players: () => table.ownership.onlinePlayers(),
    character: (player) => table.books().characterOf(player),
    rules: () => campaignDice(app, table.books().collection()),
    setOf: (path) => gatedStatblocks.diceSet?.(path),
    request: (from, answer) => table.log.requestOf(from, answer),
    logged: (roll) => table.log.rolled(roll),
    now: () => table.now(),
    randomId: () => randomHex(12),
  });
}
