import { MAX_FORMULA, parseRollDice, type SharedRollDice } from './dice.ts';
import { MAX_COMBATANTS } from './initiative.ts';
import { MAX_SCENE_ID } from './moves.ts';
import { isRecord } from './shape.ts';
import { parseOwnBars, type SharedBar } from './tokenUI.ts';
import { MAX_NAME, MAX_TOKENS, TOKEN_ID_PATTERN } from './tokens.ts';

/** Something told of single tokens of a player, by the id players know each by. */
export type ByToken<T> = Readonly<Record<string, T>>;

/** Sent to one player: which tokens of scene `scene` are theirs, and what only they are told of them. */
export interface MineMessage {
  readonly t: 'mine';
  readonly scene: string;
  /** The ids of their tokens in the scene's list, and of their combatants beside the map (`SharedCombatant.beside`; an older GM names none). */
  readonly tokens: readonly string[];
  /**
   * The dice a roll for a token is made with where they are not the scene's (`SharedRules.dice`: its
   * character's template names a set of its own). Added later: an older GM names no dice.
   */
  readonly dice?: ByToken<SharedRollDice>;
  /** The resources each player sees on their own tokens alone, beside those of the token list. Added later (level 20). */
  readonly bars?: ByToken<readonly SharedBar[]>;
  /** The initiative the GM asks the player for, each until it is rolled or taken back. Added later (level 20). */
  readonly asks?: readonly RollAsk[];
}

/** A roll for initiative the GM asks a player for: one turn of a token of theirs. */
export interface RollAsk {
  /** What the player answers it by (`RollAnswer`). */
  readonly id: string;
  /** What the GM's Atlas rolls, as the page shows it. */
  readonly formula: string;
  /** The token's name, where the player has several it could be for and players read it. */
  readonly name?: string;
}

/**
 * A player answers an ask of the GM's: the GM's Atlas rolls what it asked, in the open. It says nothing
 * else, so nothing else can count. Added later (level 20): an older GM asks for none.
 */
export interface RollAnswer {
  readonly t: 'roll-answer';
  readonly scene: string;
  readonly ask: string;
}

/** An ask's id as Atlas makes them. */
const ASK_ID_PATTERN = /^[\w-]{1,64}$/;
const isAskId = (value: unknown): value is string => typeof value === 'string' && ASK_ID_PATTERN.test(value);
const isScene = (value: unknown): value is string => typeof value === 'string' && value !== '' && value.length <= MAX_SCENE_ID;

/** What is told of `tokens` by id: entries that do not parse and those of other tokens are left out, and so is a malformed whole. */
function parseByToken<T>(value: unknown, tokens: readonly string[], parse: (entry: unknown) => T | undefined): ByToken<T> | undefined {
  if (!isRecord(value) || Object.keys(value).length > MAX_TOKENS) return undefined;
  const entries = tokens.flatMap((id): (readonly [string, T])[] => {
    const told = Object.hasOwn(value, id) ? parse(value[id]) : undefined;
    return told === undefined ? [] : [[id, told]];
  });
  return entries.length === 0 ? undefined : Object.fromEntries(entries);
}

function parseAsk(value: unknown): RollAsk | null {
  if (!isRecord(value) || !isAskId(value.id) || typeof value.formula !== 'string' || value.formula === '' || value.formula.length > MAX_FORMULA) return null;
  return { id: value.id, formula: value.formula, ...(typeof value.name === 'string' && value.name !== '' && value.name.length <= MAX_NAME && { name: value.name }) };
}

function parseAsks(value: unknown): readonly RollAsk[] | undefined {
  if (!Array.isArray(value) || value.length > MAX_COMBATANTS) return undefined;
  const asks = value.map(parseAsk).filter((ask) => ask !== null);
  return asks.length === 0 ? undefined : asks;
}

/** A player's answer as the GM reads it, or null for anything malformed. */
export function parseRollAnswer(value: Readonly<Record<string, unknown>>): RollAnswer | null {
  return isScene(value.scene) && isAskId(value.ask) ? { t: 'roll-answer', scene: value.scene, ask: value.ask } : null;
}

/** A `mine` message as the client reads it, or null where its scene or tokens are malformed. */
export function parseMine(value: Readonly<Record<string, unknown>>): MineMessage | null {
  if (typeof value.scene !== 'string' || value.scene.length > MAX_SCENE_ID || !Array.isArray(value.tokens) || value.tokens.length > MAX_TOKENS) return null;
  const tokens = value.tokens.filter((id): id is string => typeof id === 'string' && TOKEN_ID_PATTERN.test(id));
  if (tokens.length !== value.tokens.length) return null;
  const dice = parseByToken(value.dice, tokens, parseRollDice);
  const bars = parseByToken(value.bars, tokens, parseOwnBars);
  const asks = parseAsks(value.asks);
  return { t: 'mine', scene: value.scene, tokens, ...(dice !== undefined && { dice }), ...(bars !== undefined && { bars }), ...(asks !== undefined && { asks }) };
}
