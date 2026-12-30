import { sameJson } from '../../../../services/library/mergeShared';
import type { TokenLook } from '../../../../tokenLooks/lookTypes';

/** What a try to save a card that failed gave its record, which the library may hold since. */
export type TriedRecord = Readonly<Record<string, unknown>>;

/** The fields of a record an edit changes beside its art. */
export interface EditedFields {
  readonly name: string;
  readonly size: number | undefined;
  readonly tags: string[];
  readonly look: TokenLook | undefined;
  readonly showRing: boolean;
}

/**
 * What an edit stores where the record may have changed while its card was open (a plugin, another view): the card's
 * value where it differs from the value the card was opened with, else the record's as it is now.
 */
function editedOver<T>(saved: T, opened: T, now: T): T {
  return sameJson(saved, opened) ? now : saved;
}

/** `editedOver` for each part of a look, so a part the card left alone keeps what the record has now; `changed` are the card's whatever their values. */
function lookOverRecord(saved: TokenLook | undefined, opened: TokenLook | undefined, now: TokenLook | undefined, changed: ReadonlyArray<keyof TokenLook>): TokenLook | undefined {
  const keys = new Set([saved, opened, now].flatMap((look) => Object.keys(look ?? {}))) as Set<keyof TokenLook>;
  const look: Record<string, unknown> = {};
  for (const key of keys) {
    const value = changed.includes(key) ? saved?.[key] : editedOver(saved?.[key], opened?.[key], now?.[key]);
    if (value !== undefined) look[key] = value;
  }
  return Object.keys(look).length > 0 ? look : undefined;
}

/**
 * The fields an edit stores over the record as it is now (null: gone). What the record still holds of a try that failed
 * is that try's, so the card has the word there too: a card set back to how it was opened takes the failed change back.
 * `artChanged`: the edit made the token's picture anew, so the look's art is the card's.
 */
export function editedFields(card: EditedFields, opened: EditedFields, now: EditedFields | null, tried: TriedRecord | undefined, artChanged: boolean): EditedFields {
  if (!now) return card;
  const ours = (key: string, value: unknown): boolean => tried !== undefined && key in tried && sameJson(value, tried[key]);
  const field = <K extends keyof EditedFields>(key: K): EditedFields[K] => (ours(key, now[key]) ? card[key] : editedOver(card[key], opened[key], now[key]));
  const triedLook = (tried?.look ?? undefined) as TokenLook | undefined;
  const parts = new Set([card.look, opened.look, now.look].flatMap((look) => Object.keys(look ?? {}))) as Set<keyof TokenLook>;
  const changed = [...parts].filter((part) => tried !== undefined && 'look' in tried && sameJson(now.look?.[part], triedLook?.[part]));
  return {
    name: field('name'), size: field('size'), tags: field('tags'), showRing: field('showRing'),
    look: lookOverRecord(card.look, opened.look, now.look, artChanged ? [...changed, 'art'] : changed),
  };
}
