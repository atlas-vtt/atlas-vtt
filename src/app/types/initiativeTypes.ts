/**
 * Initiative Tracker Types
 * Baldur's Gate 3-inspired initiative system for combat tracking
 */

import type { InitiativeSide, SideId, SideRef } from './initiativeRulesTypes';

/**
 * A single entry in the initiative tracker
 */
export interface InitiativeEntry {
  /** Unique identifier for this entry */
  id: string;

  /** The token on the map; none for a player at the table (`partyMemberId`) or an enemy added by name (`isTokenlessEnemy`). */
  tokenId?: string;

  /** The collection's party member this entry is (`PartyMember.id`); such an entry has no token. */
  partyMemberId?: string;

  /** Display name */
  name: string;

  /** Rolled initiative value (after modifiers) */
  initiative: number;

  /**
   * Added and not yet rolled or typed: `initiative` holds 0, which the tracker shows as an empty
   * slot. Any write of `initiative` removes it (`setInitiative`); older versions leave it alone.
   */
  awaitingInitiative?: true;

  /**
   * The roll of its token's player that gives it its number, asked for by the GM or begun by the player,
   * until it has one (`setInitiative`) or the fight ends. Older versions ignore it.
   */
  asked?: AskedInitiative;

  /** The name of the player whose roll its number is, until another takes its place. Older versions ignore it. */
  rolledBy?: string;

  /**
   * The GM's own modifier, added to every roll (`ownModifier`). Every version writes it, 0 where
   * there is none, and older ones add it to their rolls.
   */
  initiativeModifier: number;

  /** `initiativeModifier` was set in the edit popup, so a 0 there is the GM's too; `undefined` clears it when patched. */
  modifierByHand?: true | undefined;

  /** Path to token image for avatar display */
  imagePath: string;

  /** Path to linked statblock note (for CMD+hover preview); `undefined` clears it when patched */
  statblockPath?: string | undefined;

  /**
   * The GM hides the combatant from the players' list, whatever it is, without hiding a token on the map
   * (`playersEntryToken`); the GM's card shows it as a hidden token's. `undefined` clears it when patched; older versions ignore it.
   */
  hiddenFromPlayers?: true | undefined;

  /**
   * The turn is at this entry: in a running fight in turn order or by cards exactly one carries it, and it
   * holds the turn unless it delayed (`currentTurn`). A fight by sides gives the turn to a side
   * (`InitiativeState.sides`) and no entry carries it. Files keep its place as `currentIndex` too (`initiativeFile.ts`).
   */
  isActive: boolean;

  /** Whether this is an NPC (vs player character) */
  isNPC: boolean;

  /** Order in the initiative list (for manual reordering) */
  order: number;

  /** Does not act in the running round (Cairn: a failed DEX save in round 1); cleared when the round ends. */
  sitsOut?: boolean;

  /**
   * Delayed its turn in a fight in turn order: it waits outside the order, and turns pass it by,
   * until it acts again (`actNow`). Older versions read the entry at its place.
   */
  delayed?: true;

  /**
   * The modifier the last roll added (the GM's own, else the statblock's). It only breaks ties
   * between equal totals and is never added to a roll; older versions ignore it.
   */
  rolledModifier?: number;

  /**
   * Set by Act Now: the tie-break of the combatant it acted before, with whose number it ties, so
   * that a later sort keeps it right before that one. A roll or an edit of its own number or
   * modifier clears it; older versions ignore it.
   */
  tieBreak?: number;

  /**
   * The card dealt to the combatant in a fight by cards (`InitiativeState.cards`): the lowest acts
   * first, and look-alikes may share one. Older versions ignore it and read the order as it stands.
   */
  card?: number;

  /** The conditions of a combatant without a token (a player at the table, an enemy added by name); a token keeps its own. */
  conditions?: string[];
  conditionValues?: Record<string, number>;
}

/**
 * A roll for initiative a player owes. Only the roll that names its id fills the number in, and only while it
 * stands. What is rolled is not kept: it follows the map's rules and the combatant's modifier (`InitiativeFormulas`).
 */
export interface AskedInitiative {
  /** Tells it from every other ask, of the same combatant too. */
  readonly id: string;
  /** Its dice are in the air. Never saved. */
  readonly thrown?: true;
}

/** A fight by sides as it runs: which side has the turn, and in what order the sides act. */
export interface SidesFight {
  /** Of the players and the opponents, the side that acts first; what older versions read. */
  first: InitiativeSide;
  /** The side whose turn it is; where sides act at once (equal rolls), any one of them. */
  active: SideId;
  /**
   * Every side in the fight's order, set from the rules or sorted by the opening roll.
   * Unset, `first` then the other.
   */
  order?: SideRef[];
  /** The dice each side rolls at the start of every round for the order: the highest first, equal rolls at once. */
  roll?: string;
  /** The rolls by round, or only round one's opening rolls in a fight that rolls once. */
  rolls?: Record<string, Record<SideId, number>>;
}

/** A fight by cards as it runs: the deck it deals, and the cards of the rounds it left. */
export interface CardsFight {
  /** The deck holds the cards 1 to `deck`. */
  deck: number;
  /** Every round deals anew; otherwise cards are dealt as the fight starts, and to newcomers. */
  eachRound?: true;
  /** Look-alikes not on the players' side share a card. */
  share?: true;
  /** Each round's cards as the round was left, by round and entry id: stepping back or on into a round takes them up again. */
  kept?: Record<string, Record<string, number>>;
}

/** The turn players are shown while somebody hidden from them acts: the last one whose holder they saw. */
export interface SeenTurn {
  /** Its round; 0 where the fight began with a hidden turn, so for the players it has not begun. */
  round: number;
  /** Who held it, an entry's id or by sides a side's; null where players saw nobody hold it. */
  holder: string | null;
  /** The hidden turn it is shown in place of (`turnKey`): a file whose turn is another was played on by an older Atlas, which left this behind. */
  during: string;
  /** Where a fight by cards has not begun for them: the entries' ids as they stood before its cards sorted them. */
  order?: string[];
}

/**
 * Full state for the initiative tracker
 */
export interface InitiativeState {
  /** All entries in the initiative order */
  entries: InitiativeEntry[];

  /** Current combat round number */
  round: number;

  /** Whether combat is currently active */
  isActive: boolean;

  /**
   * Set while a fight runs by sides: the side that acts first in a round and the one whose
   * turn it is. A fight keeps the mode it was started in, whatever the collection's rules say since.
   */
  sides?: SidesFight;

  /**
   * The order the GM dragged the sides into, for this scene's fights by sides: those named act first, in this order,
   * the rest after them as the rules have them. Older versions ignore it and go by the rules.
   */
  sideOrder?: SideId[];

  /** Set while a fight runs by cards; a fight keeps the mode it was started in. */
  cards?: CardsFight;

  /**
   * The combatants each round's start cleared `sitsOut` of, by that round, so that stepping back
   * over the start puts their marks back. Only rounds that cleared something are kept.
   */
  satOut?: Record<string, string[]>;

  /**
   * Set exactly while somebody hidden from the players acts: what they are shown of the turn meanwhile
   * (`fightForPlayers`). Every write keeps it (`withSeenTurn`). Older versions ignore it.
   */
  seenTurn?: SeenTurn;
}

/**
 * Default empty initiative state
 */
export const createDefaultInitiativeState = (): InitiativeState => ({
  entries: [],
  round: 0,
  isActive: false,
});
