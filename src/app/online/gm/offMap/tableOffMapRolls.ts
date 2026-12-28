import type { App } from 'obsidian';
import type { DiceSet } from '../../../types/diceSetTypes';
import { diceSetOfCollection, mapDiceSet } from '../../../services/diceSets/collectionDiceSets';
import { mapRules } from '../../../services/mapRules';
import { randomHex } from '../../../utils/randomHex';
import type { BookShare } from '../book/BookShare.ts';
import { activeAtlasLeaf, mapViewOf } from '../mapViewOf.ts';
import type { DiceRollResult } from '../../../types/diceTypes';
import { gatedStatblocks } from '../book/statblockGate.ts';
import type { TableLog } from '../log/TableLog.ts';
import type { Ownership } from '../ownership.ts';
import { NO_SCENE, type GmMessage } from '../../protocol/index.ts';
import { OffMapRolls } from './OffMapRolls.ts';

/** The dice of a table without a scene: the played campaign's, else those of the collection its characters come from. */
function campaignDice(app: App, collection: string | undefined): DiceSet {
  return mapRules(app, null).settings === null ? diceSetOfCollection(app, collection) : mapDiceSet(app, null);
}

/** Whether a player's message is a roll their page made without a scene, which the table's own dice roll, also while the scene the GM just shared is still on its way to them. */
export const namesNoScene = (body: unknown): boolean => typeof body === 'object' && body !== null && 't' in body && body.t === 'roll' && 'scene' in body && body.scene === NO_SCENE;

/** Throws a roll on the map view in front of the GM, as one made there shows. */
function throwInFront(app: App, result: DiceRollResult): void {
  const leaf = activeAtlasLeaf(app);
  const view = leaf === null ? null : mapViewOf(leaf);
  if (view !== null && !view.isClosing()) view.serviceManager.getEventBus().emit('dice-rolled', result);
}

/** The rolls of a running table while it shares no scene. */
export function tableOffMapRolls(app: App, table: { send(body: GmMessage, to?: string): void; now(): number; books(): BookShare; readonly log: Pick<TableLog, 'requestOf' | 'rolled'>; readonly ownership: Pick<Ownership, 'onlinePlayers'>; sharesScene(): boolean }): OffMapRolls {
  return new OffMapRolls({
    send: (body, to) => table.send(body, to),
    players: () => table.ownership.onlinePlayers(),
    character: (player) => table.books().characterOf(player),
    rules: () => campaignDice(app, table.books().collection()),
    setOf: (path) => gatedStatblocks.diceSet?.(path),
    request: (from, answer) => table.log.requestOf(from, answer),
    logged: (roll) => table.log.rolled(roll),
    // A shared scene takes what is announced on its view for a roll of the GM's
    thrown: (result) => void (table.sharesScene() || throwInFront(app, result)),
    now: () => table.now(),
    randomId: () => randomHex(12),
  });
}
