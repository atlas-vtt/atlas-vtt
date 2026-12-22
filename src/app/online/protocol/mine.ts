import { MAX_FORMULA, parseRollDice, type SharedRollDice } from './dice.ts';
import { MAX_SCENE_ID } from './moves.ts';
import { isRecord } from './shape.ts';
import { parseOwnBars, type SharedBar } from './tokenUI.ts';
import { MAX_TOKENS, TOKEN_ID_PATTERN } from './tokens.ts';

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
  /** The initiative the GM asks of the player for a token, as the formula it rolls (`PlayerRoll.initiative`), until it has a number. Added later (level 20). */
  readonly asks?: ByToken<string>;
}

/** What is told of `tokens` by id: entries that do not parse and those of other tokens are left out, and so is a malformed whole. */
function parseByToken<T>(value: unknown, tokens: readonly string[], parse: (entry: unknown) => T | undefined): ByToken<T> | undefined {
  if (!isRecord(value) || Object.keys(value).length > MAX_TOKENS) return undefined;
  const entries = tokens.flatMap((id): (readonly [string, T])[] => {
    const told = Object.hasOwn(value, id) ? parse(value[id]) : undefined;
    return told === undefined ? [] : [[id, told]];
  });
  return entries.length === 0 ? undefined : Object.fromEntries(entries);
}

const parseAsk = (value: unknown): string | undefined => (typeof value === 'string' && value !== '' && value.length <= MAX_FORMULA ? value : undefined);

/** A `mine` message as the client reads it, or null where its scene or tokens are malformed. */
export function parseMine(value: Readonly<Record<string, unknown>>): MineMessage | null {
  if (typeof value.scene !== 'string' || value.scene.length > MAX_SCENE_ID || !Array.isArray(value.tokens) || value.tokens.length > MAX_TOKENS) return null;
  const tokens = value.tokens.filter((id): id is string => typeof id === 'string' && TOKEN_ID_PATTERN.test(id));
  if (tokens.length !== value.tokens.length) return null;
  const dice = parseByToken(value.dice, tokens, parseRollDice);
  const bars = parseByToken(value.bars, tokens, parseOwnBars);
  const asks = parseByToken(value.asks, tokens, parseAsk);
  return { t: 'mine', scene: value.scene, tokens, ...(dice !== undefined && { dice }), ...(bars !== undefined && { bars }), ...(asks !== undefined && { asks }) };
}
