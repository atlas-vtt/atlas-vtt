/**
 * The running fight as the players are shown it. A combatant hidden from them takes its turn like
 * any other, and nothing they are shown may tell: not the turn, not the round, not the cards or
 * rolls a new round brings, not who sits out. Whatever players are shown of a fight is read from
 * `playersFight`; what they may do is still decided by the fight itself.
 */

import type { TokenEntity } from '../types';
import type { InitiativeEntry, InitiativeState, SeenTurn } from '../types/initiativeTypes';
import type { SideId } from '../types/initiativeRulesTypes';
import { cardRounds } from './cardDeal';
import { entrySide, entryToken } from './party';
import { backToRoundBefore, beginRound, NO_ROUND_CHANGES } from './rounds';
import { activeSides, enterSideRound, fightSideIds } from './sideOrder';
import { currentTurn } from './turnHolders';
import { giveTurn, nextOrderTurn } from './turnOrder';
import { nextSideTurn, sideActs, type SideTurnInputs } from './turns';

/** What a fight is shown by: its parts, whatever else its state holds. */
export type FightParts = Pick<InitiativeState, 'isActive' | 'round' | 'entries' | 'sides'> & Partial<Pick<InitiativeState, 'cards' | 'satOut' | 'seenTurn'>>;

type Tokens = Readonly<Record<string, TokenEntity>>;

/** Rounds stepped over to a turn seen earlier: more than any fight spends on hidden turns alone, and a bound for a damaged file. */
const MAX_ROUND_STEPS = 50;

/**
 * Whether players see `entry` in their list: none the GM hid from them (`hiddenFromPlayers`); one
 * without a token (a player at the table, an enemy added by name) always; a token's entry while its
 * token is there and not hidden.
 */
export function playersSee(entry: Pick<InitiativeEntry, 'hiddenFromPlayers' | 'tokenId'>, tokens: Tokens): boolean {
  if (entry.hiddenFromPlayers) return false;
  if (entry.tokenId === undefined) return true;
  const token = entryToken(tokens, entry);
  return token !== undefined && !token.isHidden;
}

function sideInputsOf(fight: FightParts, tokens: Tokens, defeated: ReadonlySet<string>): SideTurnInputs {
  const known = fight.sides ? fightSideIds(fight.sides) : undefined;
  return { sideOf: (entry) => entrySide(entry, tokens, known), defeated };
}

/** The fight of those the players see alone: a side nobody is seen on acts there as one nobody is tracked on. */
const seenAlone = (fight: FightParts, tokens: Tokens): InitiativeState => ({ ...fight, entries: fight.entries.filter((entry) => playersSee(entry, tokens)) });

/** The sides of the running turn that act as far as players can tell. */
function seenSides(fight: FightParts, tokens: Tokens, defeated: ReadonlySet<string>): SideId[] {
  if (!fight.sides) return [];
  const inputs = sideInputsOf(fight, tokens, defeated);
  const seen = seenAlone(fight, tokens);
  return activeSides(fight.sides, fight.round).filter((side) => sideActs(seen, side, inputs));
}

/** The running turn where players see who holds it; null while somebody hidden from them acts, and where nobody holds it. */
function turnSeen(fight: FightParts, tokens: Tokens, defeated: ReadonlySet<string>): SeenTurn | null {
  const turn = currentTurn(fight);
  if (!turn) return null;
  const holder = turn.kind === 'combatant'
    ? (playersSee(turn.entry, tokens) ? turn.entry.id : undefined)
    : seenSides(fight, tokens, defeated)[0];
  return holder === undefined ? null : { round: turn.round, holder };
}

/** Whether somebody hidden from the players acts now. */
function actsUnseen(fight: FightParts, tokens: Tokens, defeated: ReadonlySet<string>): boolean {
  return currentTurn(fight) !== null && turnSeen(fight, tokens, defeated) === null;
}

/**
 * Runs `change`, which may pass the turn of `initiative` on: where it goes from a turn players saw to
 * one they do not, the former is kept (`seenTurn`) until they see who acts again.
 */
export function keepingSeenTurn(initiative: InitiativeState, tokens: Tokens, defeated: ReadonlySet<string>, change: () => void): void {
  const left = turnSeen(initiative, tokens, defeated);
  if (left) initiative.seenTurn = left;
  change();
  if (!actsUnseen(initiative, tokens, defeated)) delete initiative.seenTurn;
}

/** Whether the turn players saw last may still be shown: its holder is in the order they see. */
function stillShown(fight: FightParts, { round, holder }: SeenTurn, tokens: Tokens): boolean {
  if (!Number.isInteger(round) || round < 1) return false;
  if (fight.sides) {
    const seen = seenAlone(fight, tokens);
    return fightSideIds(fight.sides).includes(holder) && sideActs(seen, holder, sideInputsOf(fight, tokens, new Set()), () => true);
  }
  const entry = fight.entries.find(({ id }) => id === holder);
  return entry !== undefined && entry.delayed !== true && playersSee(entry, tokens);
}

/** Puts `fight`, a copy, back (or on) into the round and the turn players saw last, with that round's marks, cards and rolls. */
function goToTurn(fight: InitiativeState, seen: SeenTurn): void {
  // Nothing is dealt here: a round players saw kept its cards
  const cards = fight.cards ? cardRounds(fight.cards, { deck: [], groupOf: ({ id }) => id }) : NO_ROUND_CHANGES;
  for (let step = 0; step < MAX_ROUND_STEPS && fight.round !== seen.round; step++) {
    if (fight.round > seen.round) {
      backToRoundBefore(fight);
      cards.steppedBack(fight);
    } else {
      beginRound(fight);
      cards.began(fight);
    }
  }
  fight.round = seen.round;
  if (fight.sides) {
    enterSideRound(fight.sides, fight.round, undefined);
    fight.sides.active = seen.holder;
  } else giveTurn(fight, fight.entries.findIndex(({ id }) => id === seen.holder));
}

/** Gives the turn of `fight`, a copy, to the next holder players will see; to nobody where none can act. */
function goToNextSeen(fight: InitiativeState, tokens: Tokens, defeated: ReadonlySet<string>): void {
  if (fight.sides) {
    const seen = seenAlone(fight, tokens);
    nextSideTurn(seen, sideInputsOf(fight, tokens, defeated));
    fight.round = seen.round;
    return;
  }
  const passedBy = new Set([...defeated, ...fight.entries.filter((entry) => !playersSee(entry, tokens)).map(({ id }) => id)]);
  nextOrderTurn(fight, { defeated: passedBy, rounds: NO_ROUND_CHANGES });
  if (actsUnseen(fight, tokens, defeated)) giveTurn(fight, -1);
}

/**
 * `fight` as players are shown it: itself while they see who acts. While somebody hidden from them
 * does, a copy in which the last turn they saw goes on; where its holder left the order they see
 * since (or the fight began with a hidden turn), the next one they will see has begun. `defeated`
 * holds the entry ids of the defeated combatants.
 */
export function playersFight<F extends FightParts>(fight: F, tokens: Tokens, defeated: ReadonlySet<string>): F {
  if (!actsUnseen(fight, tokens, defeated)) return fight;
  const copy = JSON.parse(JSON.stringify(fight)) as F;
  const seen = copy.seenTurn;
  if (seen && stillShown(copy, seen, tokens)) goToTurn(copy, seen);
  else goToNextSeen(copy, tokens, defeated);
  return copy;
}
