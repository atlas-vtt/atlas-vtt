import { isRecord } from '../utils/guards';
import { isBuiltInRingId } from './builtInRings';
import type { TokenLook } from './lookTypes';

/**
 * The vault files a look names besides its ring, read off a look as a file stores it, which may be
 * damaged or written by a newer Atlas: the whole art, the painted mask, the background picture and
 * each effect's picture and moving picture. Every one travels, moves and is kept with what wears it.
 */
const PICTURE_SLOTS: ReadonlyArray<{ readonly part: 'art' | 'over' | 'background'; readonly key: 'picture' | 'mask' }> = [
  { part: 'art', key: 'picture' },
  { part: 'over', key: 'mask' },
  { part: 'background', key: 'picture' },
];
const EFFECT_KEYS = ['picture', 'animation'] as const;

const isPath = (value: unknown): value is string => typeof value === 'string' && value !== '';

/** The vault paths of the pictures `look` names, each once. */
export function lookPictures(look: unknown): string[] {
  if (!isRecord(look)) return [];
  const paths = new Set<string>();
  for (const { part, key } of PICTURE_SLOTS) {
    const holder = look[part];
    if (isRecord(holder) && isPath(holder[key])) paths.add(holder[key]);
  }
  for (const effect of Array.isArray(look.effects) ? look.effects : []) {
    if (!isRecord(effect)) continue;
    for (const key of EFFECT_KEYS) if (isPath(effect[key])) paths.add(effect[key]);
  }
  return [...paths];
}

/**
 * `look` with the pictures it names at their new places (`moved` answers null for one that stayed),
 * or null where none moved. A new object where one did: a look read from the index may be shared.
 */
export function movedLook<T>(look: T, moved: (path: string) => string | null): T | null {
  if (!isRecord(look)) return null;
  let changed = false;
  const follow = (holder: Record<string, unknown>, key: string): Record<string, unknown> => {
    const target = isPath(holder[key]) ? moved(holder[key]) : null;
    if (target === null || target === holder[key]) return holder;
    changed = true;
    return { ...holder, [key]: target };
  };
  const next: Record<string, unknown> = { ...look };
  for (const { part, key } of PICTURE_SLOTS) {
    const holder = look[part];
    if (isRecord(holder)) next[part] = follow(holder, key);
  }
  if (Array.isArray(look.effects)) {
    next.effects = look.effects.map((effect: unknown) => (isRecord(effect) ? EFFECT_KEYS.reduce(follow, effect) : effect));
  }
  return changed ? next as T : null;
}

/** The ring of the vault's own a stored look names; null for none, a built-in ring (named only, never carried) or no look. */
export function ownRingOf(look: unknown): string | null {
  if (!isRecord(look) || !isPath(look.ring)) return null;
  return isBuiltInRingId(look.ring) ? null : look.ring;
}

/** Anything that may carry a stored look: a library token, a placed one, an encounter's saved token state. */
export type LookCarrier = { readonly look?: TokenLook | undefined } | null | undefined;

/** The pictures of the looks of `carriers`, each once. */
export function picturesOfLooks(carriers: Iterable<LookCarrier>): Set<string> {
  const paths = new Set<string>();
  for (const carrier of carriers) for (const path of lookPictures(carrier?.look)) paths.add(path);
  return paths;
}
