import { gatedRests } from '../book/restGate.ts';
import { restChangeOwners, restRecordOf } from './restEntry.ts';
import type { TableLog } from './TableLog.ts';

/** Logs every rest that reaches a character of the table the GM's Atlas takes, approved requests and the GM's own, until the answer is called; `heard` is told of each first. */
export function logRests(log: TableLog, playersOf: (characterId: string) => string[], heard: (notePath: string, button: string) => void): () => void {
  return gatedRests.onRested((rest) => {
    heard(rest.notePath, rest.button.id);
    const players = playersOf(rest.characterId);
    const changePlayers = restChangeOwners(rest).map((id) => (id === rest.characterId ? [] : playersOf(id)));
    if (players.length > 0 || changePlayers.some((list) => list.length > 0)) log.rested(restRecordOf(rest), players, changePlayers);
  });
}
