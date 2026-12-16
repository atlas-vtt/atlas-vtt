import { produce } from 'immer';
import type { HistorySnapshot, HistoryState, HistoryStep } from './history';
import type { SceneObjectRecords } from './sceneObjectKinds';
import { removeObjectsIn } from './sceneObjectWrites';
import { isRecord } from '../utils/guards';

type Timeline = Pick<HistoryState, 'pastStates' | 'futureStates'>;

/** Whether two `objects` hold the same objects, by reference, in the same collections and order. */
function sameObjects(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!isRecord(a) || !isRecord(b)) return false;
  return sameEntries(a, b, (x, y) => x === y || (isRecord(x) && isRecord(y) && sameEntries(x, y, Object.is)));
}

function sameEntries(a: Record<string, unknown>, b: Record<string, unknown>, same: (x: unknown, y: unknown) => boolean): boolean {
  const keys = Object.keys(a);
  const other = Object.keys(b);
  return keys.length === other.length && keys.every((key, i) => other[i] === key && same(a[key], b[key]));
}

/**
 * A history in which the scene objects `ids` never were: objects that left the scene for good
 * (their art went to the trash) must not come back by undo or redo. Every step loses them, with
 * what goes along with them (a token's auras), on both sides; a step that changed nothing else
 * goes, so no undo is left that does nothing. A side the steps share stays shared.
 */
export function withoutObjects({ pastStates, futureStates }: Timeline, ids: readonly string[]): Timeline {
  const rewritten = new Map<unknown, unknown>();
  const forget = (objects: unknown): unknown => {
    if (!isRecord(objects)) return objects;
    if (!rewritten.has(objects)) {
      rewritten.set(objects, produce(objects as SceneObjectRecords, (draft) => removeObjectsIn({ objects: draft }, ids, 'go')));
    }
    return rewritten.get(objects);
  };
  const side = (snapshot: HistorySnapshot): HistorySnapshot => {
    const objects = forget(snapshot.objects);
    return objects === snapshot.objects ? snapshot : { ...snapshot, objects };
  };
  const kept = (steps: readonly HistoryStep[]): HistoryStep[] => steps
    .map(({ before, after }) => ({ before: side(before), after: side(after) }))
    .filter(({ before, after }) => Object.keys(before).some((branch) => (
      branch === 'objects' ? !sameObjects(before.objects, after.objects) : before[branch] !== after[branch]
    )));
  return { pastStates: kept(pastStates), futureStates: kept(futureStates) };
}
