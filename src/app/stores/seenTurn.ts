/**
 * Keeps the turn players are shown while somebody hidden from them acts (`InitiativeState.seenTurn`).
 * It is worked out in every write of the store, not by the actions: a turn becomes a hidden one or a
 * seen one by Next turn, and as well by hiding, revealing or deleting a token, by an undo or a load.
 */

import type { RulesLookup } from '../gameSystems/mapRules';
import { defeatedCombatants } from '../initiative/defeated';
import { turnSeen } from '../initiative/playersFight';
import { mapResources } from '../resources/collectionResources';
import type { ViewAtlasState } from '../storeFactory';
import type { TokenEntity } from '../types';
import type { InitiativeState, SeenTurn } from '../types/initiativeTypes';
import { isRecord } from '../utils/guards';
import { settledWrites, valueAfter, type ViewMiddleware } from './settledWrites';

/** A scene as far as the turn players are shown follows from it. */
interface TurnScene {
  readonly initiative: InitiativeState;
  readonly tokens: Readonly<Record<string, TokenEntity>>;
  readonly mapPath: string | null | undefined;
  readonly isMapLoading: boolean | undefined;
  readonly fightsStarted?: number | undefined;
}

const NOBODY: ReadonlySet<string> = new Set();

function readTurn({ initiative, tokens, mapPath }: TurnScene, rules: RulesLookup): SeenTurn | 'hidden' | null {
  // Only a side's turn hangs on who is defeated
  const defeated = initiative.sides ? defeatedCombatants(initiative.entries, tokens, mapResources(rules, mapPath)) : NOBODY;
  return turnSeen(initiative, tokens, defeated);
}

function isSeenTurn(value: unknown): value is SeenTurn {
  return isRecord(value) && Number.isInteger(value.round) && Number(value.round) >= 0 && (value.holder === null || typeof value.holder === 'string');
}

/** What players go on being shown in `next`, whose turn is a hidden one. */
function shownInstead(previous: TurnScene, next: TurnScene, rules: RulesLookup): SeenTurn {
  const { initiative } = next;
  const loads = previous.isMapLoading === true || next.isMapLoading === true || previous.mapPath !== next.mapPath;
  if (!loads && previous.fightsStarted !== next.fightsStarted) {
    return { round: 0, holder: null, ...(initiative.cards && { order: previous.initiative.entries.map(({ id }) => id) }) };
  }
  if (isSeenTurn(initiative.seenTurn)) return initiative.seenTurn;
  const nobody: SeenTurn = { round: initiative.round, holder: null };
  if (loads || !previous.initiative.isActive) return nobody;
  const left = readTurn(previous, rules);
  return left === null || left === 'hidden' ? nobody : left;
}

/** Applied to every write of a view store; `rules` say who is defeated. */
export function withSeenTurn(rules: RulesLookup): ViewMiddleware {
  return settledWrites((previous, next, replace) => {
    const value = <K extends keyof ViewAtlasState>(key: K): ViewAtlasState[K] | undefined => valueAfter(previous, next, replace, key);
    const initiative = value('initiative');
    const tokens = value('objects')?.tokens;
    if (!initiative || !tokens || (initiative === previous.initiative && tokens === previous.objects.tokens)) return next;
    const scene: TurnScene = { initiative, tokens, mapPath: value('mapPath'), isMapLoading: value('isMapLoading'), fightsStarted: value('fightsStarted') };
    const before: TurnScene = { ...previous, tokens: previous.objects.tokens };
    const shown = initiative.isActive && readTurn(scene, rules) === 'hidden' ? shownInstead(before, scene, rules) : undefined;
    if (shown === initiative.seenTurn) return next;
    const { seenTurn: _, ...fight } = initiative;
    // Frozen as every state of the store is
    return { ...next, initiative: Object.freeze(shown ? { ...fight, seenTurn: shown } : fight) };
  });
}
