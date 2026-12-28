/**
 * Keeps the turn players are shown while somebody hidden from them acts (`InitiativeState.seenTurn`).
 * It is worked out in every write of the store, not by the actions: a turn becomes a hidden one or a
 * seen one by Next turn, and as well by hiding, revealing or deleting a token, by an undo or a load.
 */

import type { RulesLookup } from '../gameSystems/mapRules';
import { defeatedCombatants } from '../initiative/defeated';
import { holderSeen, turnSeen } from '../initiative/playersFight';
import { currentTurnKey } from '../initiative/turnHolders';
import { mapResources } from '../resources/collectionResources';
import type { ViewAtlasState } from '../storeFactory';
import type { TokenEntity } from '../types';
import type { InitiativeState, SeenTurn } from '../types/initiativeTypes';
import { isRecord, isStringArray } from '../utils/guards';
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

function readTurn({ initiative, tokens, mapPath }: TurnScene, rules: RulesLookup): ReturnType<typeof turnSeen> {
  // Only a side's turn hangs on who is defeated
  const defeated = initiative.sides ? defeatedCombatants(initiative.entries, tokens, mapResources(rules, mapPath)) : NOBODY;
  return turnSeen(initiative, tokens, defeated);
}

/** Whether `value`, from a scene's file, is what Atlas kept there for the hidden turn `during` of `round`. */
function isKeptFor(during: string, round: number, value: unknown): value is SeenTurn {
  return isRecord(value) && value.during === during && Number.isInteger(value.round) && Number(value.round) >= 0 && Number(value.round) <= round
    && (value.holder === null || typeof value.holder === 'string') && (value.order === undefined || isStringArray(value.order));
}

/** The turn players saw before `next`, whose own is hidden. */
function seenBefore(previous: TurnScene, { initiative, mapPath, isMapLoading, fightsStarted }: TurnScene, during: string, rules: RulesLookup): Omit<SeenTurn, 'during'> {
  const nobody = { round: initiative.round, holder: null };
  if (previous.isMapLoading === true || isMapLoading === true || previous.mapPath !== mapPath) return isKeptFor(during, initiative.round, initiative.seenTurn) ? initiative.seenTurn : nobody;
  if (previous.fightsStarted !== fightsStarted) return { round: 0, holder: null, ...(initiative.cards && { order: previous.initiative.entries.map(({ id }) => id) }) };
  if (initiative.seenTurn) return initiative.seenTurn;
  const left = previous.initiative.isActive ? readTurn(previous, rules) : null;
  return left === null || left === 'hidden' ? nobody : left;
}

/**
 * What players go on being shown in `next`, whose turn is a hidden one. A holder gone from their sight
 * holds it no longer, whoever brings them back: that turn is over, and must not begin again.
 */
function shownInstead(previous: TurnScene, next: TurnScene, rules: RulesLookup): SeenTurn {
  const { initiative, tokens } = next;
  const during = currentTurnKey(initiative) ?? '';
  const before = seenBefore(previous, next, during, rules);
  const holder = before.holder !== null && holderSeen(initiative, tokens, before.holder) ? before.holder : null;
  const kept = initiative.seenTurn;
  return kept === before && kept.holder === holder && kept.during === during ? kept : { ...before, holder, during };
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
    // Frozen as every state of the store is: one just read from a file is not, and `fightForPlayers` keeps its picture of a frozen fight alone
    if (shown === initiative.seenTurn) {
      Object.freeze(initiative);
      return next;
    }
    const { seenTurn: _, ...fight } = initiative;
    return { ...next, initiative: Object.freeze(shown ? { ...fight, seenTurn: shown } : fight) };
  });
}
