import { parsePeople, type TablePerson } from './chat.ts';

/** The first GM level that takes a player's raised hand and tells who raised theirs. */
export const HANDS_GM_LEVEL = 20;

/** A player raises their hand, or lowers it. */
export interface PlayerHand {
  readonly t: 'hand';
  readonly up: boolean;
}

/** The hands that are up, whole at every change, in the order they went up. They belong to the table, not to a scene. */
export interface HandsMessage {
  readonly t: 'hands';
  readonly hands: readonly TablePerson[];
}

export const parsePlayerHand = (value: Record<string, unknown>): PlayerHand | null => (typeof value.up === 'boolean' ? { t: 'hand', up: value.up } : null);

export function parseHands(value: Record<string, unknown>): HandsMessage | null {
  const hands = parsePeople(value.hands);
  return hands === null ? null : { t: 'hands', hands };
}
