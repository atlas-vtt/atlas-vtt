/**
 * The running fight as the players are shown it. A combatant hidden from them takes its turn like
 * any other, and nothing they are shown may tell: not the turn, not the round, not the cards or
 * rolls a new round brings, not who sits out. Whatever players are shown, sent or let hear of a
 * fight is read from `fightForPlayers` (lint: `atlas/players-fight`), and so is whose token they may
 * move: a refusal tells as much as a word.
 */

import type { TokenEntity } from '../types';
import type { InitiativeEntry, InitiativeState, SeenTurn, SidesFight } from '../types/initiativeTypes';
import type { SideId } from '../types/initiativeRulesTypes';
import { isBuiltInSide } from '../gameSystems/initiativeSideRules';
import { textForPlayers } from '../services/noteText/noteText';
import { cardRounds } from './cardDeal';
import { entrySide, entryToken } from './party';
import { backToRoundBefore, beginRound, NO_ROUND_CHANGES } from './rounds';
import { activeSides, enterSideRound, fightSideIds } from './sideOrder';
import { currentTurn, NO_SIDE } from './turnHolders';
import { giveTurn, renumber } from './turnOrder';
import { sideActs } from './turns';

/** What a fight is shown by: its parts, whatever else its state holds. */
export type FightParts = Pick<InitiativeState, 'isActive' | 'round' | 'entries' | 'sides'> & Partial<Pick<InitiativeState, 'cards' | 'satOut' | 'seenTurn'>>;

type Tokens = Readonly<Record<string, TokenEntity>>;

/** A scene as far as its fight is read from it. */
export interface FightScene<F extends FightParts = FightParts> {
  readonly initiative?: F | undefined;
  readonly objects: { readonly tokens: Tokens };
}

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

/** `fight` with the combatants players see alone: while a hidden one acts nobody of them has the turn, and by sides those of the acting side they see. */
export function amongSeen<F extends FightParts>(fight: F, tokens: Tokens): F {
  return { ...fight, entries: fight.entries.filter((entry) => playersSee(entry, tokens)) };
}

/** The sides of the running turn that act as far as players can tell: one nobody is seen on acts there as one nobody is tracked on. */
function seenSides(fight: FightParts, sides: SidesFight, tokens: Tokens, defeated: ReadonlySet<string>): SideId[] {
  const known = fightSideIds(sides);
  const alone = amongSeen(fight, tokens);
  return activeSides(sides, fight.round).filter((side) => sideActs(alone, side, { sideOf: (entry) => entrySide(entry, tokens, known), defeated }));
}

/** Which sides players know of: the two every fight has, and the named ones they see somebody on. */
function sideKnown({ entries }: Pick<FightParts, 'entries'>, sides: SidesFight, tokens: Tokens): (side: SideId) => boolean {
  const known = fightSideIds(sides);
  const seen = new Set(entries.filter((entry) => playersSee(entry, tokens)).map((entry) => entrySide(entry, tokens, known)));
  return (side) => isBuiltInSide(side) || seen.has(side);
}

/** Whether players see the `holder` of a turn (`SeenTurn.holder`) in the fight still. */
export function holderSeen(fight: FightParts, tokens: Tokens, holder: string): boolean {
  if (fight.sides) return sideKnown(fight, fight.sides, tokens)(holder);
  return fight.entries.some((entry) => entry.id === holder && playersSee(entry, tokens));
}

/**
 * The running turn where players see who holds it, `hidden` while somebody hidden from them acts, and
 * null where nobody holds it. By sides `defeated` (entry ids) says who no longer acts for a side.
 */
export function turnSeen(fight: FightParts, tokens: Tokens, defeated: ReadonlySet<string>): Omit<SeenTurn, 'during'> | 'hidden' | null {
  const turn = currentTurn(fight);
  if (!turn) return null;
  const holder = turn.kind === 'combatant'
    ? (playersSee(turn.entry, tokens) ? turn.entry.id : undefined)
    : fight.sides && seenSides(fight, fight.sides, tokens, defeated)[0];
  return holder === undefined ? 'hidden' : { round: turn.round, holder };
}

/**
 * The fight as token `tokenId` shows it by what it does: to everybody what players are shown where they see the token, since
 * its ruler and its movement stand on their screens too; the fight itself for a token hidden from them, and where there is none.
 */
export function fightAround<F extends FightParts>(scene: FightScene<F>, tokenId: string | null): F | undefined {
  const token = tokenId === null ? undefined : scene.objects.tokens[tokenId];
  return token && !token.isHidden ? fightForPlayers(scene) : scene.initiative;
}

/** Whether the fight runs as far as players know: one that began with a hidden turn has not begun for them. */
export function runsForPlayers(fight: Pick<FightParts, 'isActive' | 'seenTurn'> | undefined): boolean {
  return fight?.isActive === true && fight.seenTurn?.round !== 0;
}

/** Puts `fight`, a copy, back to before it started: nobody's turn, no round, and nothing its start dealt, rolled or sorted. */
function beforeStart(fight: FightParts, order: readonly string[] | undefined): void {
  fight.isActive = false;
  fight.round = 0;
  delete fight.sides;
  delete fight.cards;
  delete fight.satOut;
  for (const entry of fight.entries) {
    entry.isActive = false;
    delete entry.card;
    delete entry.sitsOut;
    delete entry.delayed;
  }
  if (!order) return;
  const place = ({ id }: InitiativeEntry): number => (order.includes(id) ? order.indexOf(id) : order.length);
  fight.entries.sort((a, b) => place(a) - place(b));
  renumber(fight.entries);
}

/** Puts `fight`, a copy, into the round players saw last, with that round's marks, cards and rolls. */
function goToRound(fight: InitiativeState, round: number): void {
  // Nothing is dealt here: a round players saw kept its cards
  const cards = fight.cards ? cardRounds(fight.cards, { deck: [], groupOf: ({ id }) => id }) : NO_ROUND_CHANGES;
  for (let step = 0; step < MAX_ROUND_STEPS && fight.round !== round; step++) {
    if (fight.round > round) {
      backToRoundBefore(fight);
      cards.steppedBack(fight);
    } else {
      beginRound(fight);
      cards.began(fight);
    }
  }
  fight.round = round;
  if (fight.sides) enterSideRound(fight.sides, round, undefined);
}

/**
 * The turn players saw last goes on in `fight`, a copy. One who delayed since still has it: that they
 * wait shows as the next turn begins. Where its holder is gone from the players' list the turn is
 * nobody's, as when a creature vanishes in the middle of its own.
 */
function goToTurn(fight: InitiativeState, { round, holder }: SeenTurn): void {
  goToRound(fight, round);
  if (fight.sides) {
    fight.sides.active = holder ?? NO_SIDE;
    return;
  }
  const index = fight.entries.findIndex(({ id }) => id === holder);
  giveTurn(fight, index);
  delete fight.entries[index]?.delayed;
}

/** `sides` without the named ones players see nobody on, which are a secret of their own; the turn stays with a side they know, else with none. */
function sidesSeen(fight: FightParts, sides: SidesFight, tokens: Tokens): SidesFight {
  const isSeen = sideKnown(fight, sides, tokens);
  if (fightSideIds(sides).every(isSeen)) return sides;
  return {
    ...sides,
    active: [sides.active, ...activeSides(sides, fight.round)].find(isSeen) ?? NO_SIDE,
    ...(sides.order && { order: sides.order.filter(({ id }) => isSeen(id)) }),
    ...(sides.rolls && { rolls: Object.fromEntries(Object.entries(sides.rolls).map(([round, rolls]) => [round, Object.fromEntries(Object.entries(rolls).filter(([side]) => isSeen(side)))])) }),
  };
}

/** An entry by the name players may read; the entry itself where that is its name. */
function namedForPlayers(entry: InitiativeEntry): InitiativeEntry {
  const name = textForPlayers(entry.name, 'a combatant');
  return name === entry.name ? entry : { ...entry, name };
}

function shownFight<F extends FightParts>(fight: F, tokens: Tokens): F {
  const { seenTurn } = fight;
  const told: F = seenTurn ? JSON.parse(JSON.stringify(fight)) as F : { ...fight };
  delete told.seenTurn;
  if (seenTurn?.round === 0) beforeStart(told, seenTurn.order);
  else if (seenTurn) goToTurn(told, seenTurn);
  told.entries = amongSeen(told, tokens).entries.map(namedForPlayers);
  if (told.sides) told.sides = sidesSeen(told, told.sides, tokens);
  return told;
}

/** All a fight as players are shown it takes from the tokens: whom of its combatants they see, by sides on which side. */
function readOfTokens({ entries, sides }: FightParts, tokens: Tokens): string {
  const known = sides && fightSideIds(sides);
  return JSON.stringify(entries.map((entry) => playersSee(entry, tokens) && (known ? entrySide(entry, tokens, known) : true)));
}

/**
 * What each fight was last shown as: many readers ask on every change of a scene, and draw anew where
 * they are given another. A token that moves or is hurt leaves it the same. Only fights nothing can write to any more are kept.
 */
const shown = new WeakMap<FightParts, { readonly tokens: Tokens; readonly read: string; readonly told: FightParts }>();

/**
 * The scene's fight as players are shown it: those they see, by names without the GM's comments, and the sides they know of. While somebody
 * hidden from them acts, the turn they saw last (`seenTurn`, kept by `withSeenTurn`) goes on until the
 * next one they see, and a fight that began with a hidden turn stands as before its start.
 */
export function fightForPlayers<F extends FightParts>(scene: FightScene<F> & { readonly initiative: F }): F;
export function fightForPlayers<F extends FightParts>(scene: FightScene<F>): F | undefined;
export function fightForPlayers<F extends FightParts>({ initiative, objects }: FightScene<F>): F | undefined {
  if (initiative === undefined) return undefined;
  const { tokens } = objects;
  const before = shown.get(initiative);
  if (before?.tokens === tokens) return before.told as F;
  const read = readOfTokens(initiative, tokens);
  const told = before?.read === read ? before.told as F : shownFight(initiative, tokens);
  if (Object.isFrozen(initiative)) shown.set(initiative, { tokens, read, told });
  return told;
}
