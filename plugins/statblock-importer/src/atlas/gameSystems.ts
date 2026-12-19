/**
 * The game systems Atlas knows (API 0.3): its built-in ones and the user's, each with the kinds of statblock it writes
 * and the template each kind starts from. Read by shape; an Atlas before 0.3 has none, and the importer offers its
 * templates alone.
 */

import { callOf, isRecord, isString, listOf } from './apiShape';

/** A kind of statblock a system writes ("Creature", "Hazard"), and the template it is read into. */
export interface StatblockRole {
  readonly name: string;
  readonly templateId: string;
}

export interface GameSystem {
  readonly id: string;
  /** In Atlas's words, as its collection settings name it. */
  readonly name: string;
  /** Never empty: a system without kinds is none the importer can read into. */
  readonly roles: readonly StatblockRole[];
}

/** Atlas's game systems as it lists them now; Atlas failing to list them reads as none. */
export type ListGameSystems = () => readonly GameSystem[];

function roleOf(value: unknown): StatblockRole | null {
  return isRecord(value) && isString(value.name) && isString(value.templateId) && value.templateId !== '' ? { name: value.name, templateId: value.templateId } : null;
}

/** The kinds of statblock Atlas lists for a system or a collection; `null` where it lists none the importer can read into. */
export function rolesOf(value: unknown): readonly StatblockRole[] | null {
  const roles = listOf(value, roleOf);
  return roles.length > 0 ? roles : null;
}

function systemOf(value: unknown): GameSystem | null {
  if (!isRecord(value) || !isString(value.id) || value.id === '' || !isString(value.name)) return null;
  const roles = rolesOf(value.statblockRoles);
  return roles ? { id: value.id, name: value.name, roles } : null;
}

/** Atlas's list of game systems; `null` where it has none. */
export function gameSystemsOf(api: Record<string, unknown>): ListGameSystems | null {
  const list = callOf(api.gameSystems, 'list');
  if (!list) return null;
  return () => {
    try {
      return listOf(list(), systemOf);
    } catch (error: unknown) {
      console.error('[Atlas Statblock Importer] Atlas could not list its game systems', error);
      return [];
    }
  };
}

/** The distinct templates kinds of statblock are read into, in the order the kinds name them. */
export function roleTemplateIds(roles: readonly StatblockRole[]): readonly string[] {
  return [...new Set(roles.map((role) => role.templateId))];
}
