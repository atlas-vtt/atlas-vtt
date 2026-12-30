import type { TokenLook } from '../../../../tokenLooks/lookTypes';

const same = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);

/**
 * What an edit stores where the record may have changed while its card was open (a plugin, another view): the card's
 * value where it differs from the value the card was opened with, else the record's as it is now.
 */
export function editedOver<T>(saved: T, opened: T, now: T): T {
  return same(saved, opened) ? now : saved;
}

/** `editedOver` for each part of a look, so a part the card left alone keeps what the record has now; `changed` are the card's whatever their values. */
export function lookOverRecord(saved: TokenLook | undefined, opened: TokenLook | undefined, now: TokenLook | undefined, changed: ReadonlyArray<keyof TokenLook> = []): TokenLook | undefined {
  const keys = new Set([saved, opened, now].flatMap((look) => Object.keys(look ?? {}))) as Set<keyof TokenLook>;
  const look: Record<string, unknown> = {};
  for (const key of keys) {
    const value = changed.includes(key) ? saved?.[key] : editedOver(saved?.[key], opened?.[key], now?.[key]);
    if (value !== undefined) look[key] = value;
  }
  return Object.keys(look).length > 0 ? look : undefined;
}
