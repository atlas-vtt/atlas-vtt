import { produce } from 'immer';
import type { TokenEntity } from '../types';
import type { HistorySnapshot, HistoryState, HistoryStep } from './history';
import type { SceneObjectRecords } from './sceneObjectKinds';
import { removeObjectsIn } from './sceneObjectWrites';
import { isRecord } from '../utils/guards';

type Timeline = Pick<HistoryState, 'pastStates' | 'futureStates'>;

const EMPTY: Readonly<Record<string, unknown>> = Object.freeze({});

/** How deep a step's branches are compared: `objects` by collection and object, `turnMoves` by token, the rest by reference. */
const DEPTHS: Readonly<Record<string, number>> = { objects: 2, turnMoves: 1 };

/**
 * Whether `a` and `b` hold the same values by reference, `depth` records deep: the last level in the
 * same order (the order tokens lie in), and a missing record counting as an empty one, as the
 * history's own comparison has it (`towards`).
 */
function same(a: unknown, b: unknown, depth: number): boolean {
  if (a === b) return true;
  const x = a ?? EMPTY;
  const y = b ?? EMPTY;
  if (depth === 0 || !isRecord(x) || !isRecord(y)) return false;
  if (depth > 1) return [...new Set([...Object.keys(x), ...Object.keys(y)])].every((key) => same(x[key], y[key], depth - 1));
  const keys = Object.keys(x);
  const other = Object.keys(y);
  return keys.length === other.length && keys.every((key, i) => other[i] === key && Object.is(x[key], y[key]));
}

/** `rewrite`, run once per value: a side the steps share stays shared. */
function once(rewrite: (value: unknown) => unknown): (value: unknown) => unknown {
  const done = new Map<unknown, unknown>();
  return (value) => {
    if (!done.has(value)) done.set(value, rewrite(value));
    return done.get(value);
  };
}

function pickedIn(objects: unknown, goes: (token: TokenEntity) => boolean): string[] {
  if (!isRecord(objects)) return [];
  const { tokens }: SceneObjectRecords = objects;
  return Object.entries(tokens ?? {}).filter(([, token]) => goes(token)).map(([id]) => id);
}

/**
 * A history in which the tokens `goes` picks never were: tokens whose art went to the trash must
 * not come back by undo or redo. Every step loses them, with what goes along with them (a token's
 * auras) and what it counted of their movement, on both sides; a step that then changes nothing
 * the GM sees goes, so no undo is left that does nothing.
 */
export function withoutTokens({ pastStates, futureStates }: Timeline, goes: (token: TokenEntity) => boolean): Timeline {
  const steps = [...pastStates, ...futureStates];
  const gone = new Set(steps.flatMap(({ before, after }) => [...pickedIn(before.objects, goes), ...pickedIn(after.objects, goes)]));
  const forgetObjects = once((objects) => {
    const ids = pickedIn(objects, goes);
    return ids.length === 0 || !isRecord(objects) ? objects : produce<SceneObjectRecords>(objects, (draft) => removeObjectsIn({ objects: draft }, ids, 'go'));
  });
  const forgetMoves = once((moves) => {
    if (!isRecord(moves) || !Object.keys(moves).some((id) => gone.has(id))) return moves;
    return Object.fromEntries(Object.entries(moves).filter(([id]) => !gone.has(id)));
  });
  const side = (snapshot: HistorySnapshot): HistorySnapshot => {
    const objects = forgetObjects(snapshot.objects);
    const turnMoves = forgetMoves(snapshot.turnMoves);
    if (objects === snapshot.objects && turnMoves === snapshot.turnMoves) return snapshot;
    return { ...snapshot, objects, ...('turnMoves' in snapshot && { turnMoves }) };
  };
  const kept = (timeline: readonly HistoryStep[]): HistoryStep[] => timeline
    .map(({ before, after }) => ({ before: side(before), after: side(after) }))
    .filter(({ before, after }) => Object.keys(before).some((branch) => !same(before[branch], after[branch], DEPTHS[branch] ?? 0)));
  return { pastStates: kept(pastStates), futureStates: kept(futureStates) };
}

/**
 * A history in which every step holds the tokens as `change` changes them, on both sides: what Atlas
 * changes on placed tokens outside the GM's steps (the look a deleted library token's placements keep,
 * the ring switch older versions read) stays when the GM undoes a step taken before. `change` answers
 * for each token as a step holds it, null where it changes nothing.
 */
export function withTokensChanged({ pastStates, futureStates }: Timeline, change: (token: TokenEntity) => Partial<TokenEntity> | null): Timeline {
  const changeObjects = once((objects) => {
    if (!isRecord(objects)) return objects;
    const { tokens }: SceneObjectRecords = objects;
    const changed = Object.entries(tokens ?? {}).flatMap(([id, token]) => {
      const changes = change(token);
      return changes ? [[id, { ...token, ...changes }] as const] : [];
    });
    return changed.length === 0 ? objects : { ...objects, tokens: { ...tokens, ...Object.fromEntries(changed) } };
  });
  const side = (snapshot: HistorySnapshot): HistorySnapshot => {
    const objects = changeObjects(snapshot.objects);
    return objects === snapshot.objects ? snapshot : { ...snapshot, objects };
  };
  const changed = (timeline: readonly HistoryStep[]): HistoryStep[] => timeline.map(({ before, after }) => ({ before: side(before), after: side(after) }));
  return { pastStates: changed(pastStates), futureStates: changed(futureStates) };
}
