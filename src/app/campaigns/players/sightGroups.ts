/**
 * Players who see together while the table's Shared vision is off, as when the party splits: each player
 * of a group has the group's number, and a group of one is none.
 */

import { MAX_CAMPAIGN_PLAYERS } from '../../online/protocol/index';
import { isRecord } from '../../utils/guards';
import type { StoredRecord } from '../../services/recordFiles/recordLayout';

/** A player as far as their group goes. */
export interface GroupedPlayer {
  readonly id: string;
  readonly sightGroup?: number;
}

/** A group's number as stored; null for none and for anything that is no such number. */
export function readSightGroup(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_CAMPAIGN_PLAYERS ? value : null;
}

/** The players other than `playerId` who see together with them. */
export function seesWith<Player extends GroupedPlayer>(players: readonly Player[], playerId: string): Player[] {
  const group = players.find((player) => player.id === playerId)?.sightGroup;
  return group === undefined ? [] : players.filter((player) => player.id !== playerId && player.sightGroup === group);
}

/** Each stored player's group; players without one are left out. */
function groupsOf(players: Readonly<Record<string, unknown>>): Map<string, number> {
  return new Map(Object.entries(players).flatMap(([id, entry]) => {
    const group = isRecord(entry) ? readSightGroup(entry.sightGroup) : null;
    return group === null ? [] : [[id, group] as const];
  }));
}

/** The lowest number no group has. */
function freeGroup(groups: ReadonlyMap<string, number>): number {
  const taken = new Set(groups.values());
  let group = 1;
  while (taken.has(group)) group += 1;
  return group;
}

/**
 * The players file with `otherId` seeing together with `playerId` (and everyone in that player's group), taken
 * out of any group they were in before, while a `playerId` who saw alone joins the group `otherId` is in; or, `together` false, with `otherId` seeing alone. A player left alone in
 * a group leaves it too. Players the file does not have change nothing.
 */
export function withSeenTogether<Stored extends StoredRecord>(stored: Stored, playerId: string, otherId: string, together: boolean): Stored {
  const players = stored.players;
  if (!isRecord(players) || !isRecord(players[playerId]) || !isRecord(players[otherId]) || playerId === otherId) return stored;
  const groups = groupsOf(players);
  if (together) {
    const group = groups.get(playerId) ?? groups.get(otherId) ?? freeGroup(groups);
    groups.set(playerId, group).set(otherId, group);
  } else groups.delete(otherId);
  return { ...stored, players: grouped(players, groups) };
}

/** `players` each in their group of `groups`, and those alone in one in none. */
function grouped(players: Readonly<Record<string, unknown>>, groups: ReadonlyMap<string, number>): Record<string, unknown> {
  const sizes = new Map<number, number>();
  for (const group of groups.values()) sizes.set(group, (sizes.get(group) ?? 0) + 1);
  const next = Object.entries(players).map(([id, entry]): [string, unknown] => {
    if (!isRecord(entry)) return [id, entry];
    const { sightGroup: _left, ...rest } = entry;
    const group = groups.get(id);
    return [id, group !== undefined && sizes.get(group)! > 1 ? { ...rest, sightGroup: group } : rest];
  });
  return Object.fromEntries(next);
}

/** `players` without a player alone in a group, as removing one from the campaign may leave another. */
export const withoutLoneGroups = (players: Readonly<Record<string, unknown>>): Record<string, unknown> => grouped(players, groupsOf(players));
