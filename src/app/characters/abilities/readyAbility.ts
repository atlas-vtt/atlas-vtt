/**
 * An ability the GM keeps ready as a note (a feat, a spell, a boon) as an ability list of a
 * character's statblock writes it: its name and text under the list's keys, the note's properties
 * that are one of the list's parts, and its uses. Pure.
 */

import type { RecoveryButton } from '../../recovery/recoveryTypes';
import { valueForPlayers } from '../../online/gm/book/valueForPlayers.ts';
import { textForPlayers } from '../../services/noteText/noteText';
import type { EntryExtraShape, EntryShape, FieldValue } from '../../statblocks/model/templateTypes';
import { isEmptyValue } from '../../statblocks/values/emptyValue';
import { withEntryCounter } from '../../statblocks/values/entryCounters';
import { entryNameKey, entryTextKey, extraValue } from '../../statblocks/values/entryValues';
import { splitListText } from '../../statblocks/values/listText';
import { parseNumberText } from '../../statblocks/values/numberText';
import { valueText } from '../../statblocks/values/valueText';

/** The most of a note's text an ability takes. */
export const MAX_READY_TEXT = 20_000;
/** The most uses an ability is given with, as a player's form allows. */
const MAX_USES = 99;

const TEXT = /^(description|desc|text|effect|effects)$/i;
const USES = /^(uses|max[ _-]?uses|charges)$/i;
const RESET = /^(resets?|recharges?|refresh|refreshes|recovery)$/i;

export interface ReadyAbility {
  readonly name: string;
  readonly text: string;
  /** The note's properties that hold something, by name, without what the GM wrote in them for themselves. */
  readonly properties: ReadonlyMap<string, FieldValue>;
}

/**
 * The ability a note holds. Its text is the property that describes it, else what the note says
 * below its properties (`body`, as players may read it: `questBody`): a note that has both keeps the
 * second for the GM, also where nothing of the first is for players.
 */
export function readyAbility(name: string, frontmatter: Readonly<Record<string, FieldValue>>, body: string): ReadyAbility {
  // Each text by itself, before a list becomes one line: half a comment in one item would close on half of another's
  const properties = new Map(Object.entries(frontmatter).filter(([, value]) => !isEmptyValue(value)).map(([key, value]) => [key, valueForPlayers(value, name) as FieldValue]));
  const described = [...properties].find(([key]) => TEXT.test(key))?.[1];
  const text = described === undefined ? body : valueText(described);
  return { name: textForPlayers(name, name) || name, text: text.slice(0, MAX_READY_TEXT).trim(), properties };
}

/** Names as they compare: "Casting time" is `casting_time`. */
const plain = (name: string): string => name.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/** What of a property fits a part: among a choice's options only those it has, in their order. */
function partValue(extra: EntryExtraShape, value: FieldValue): FieldValue | undefined {
  const text = valueText(value);
  if (extra.type !== 'choice') return extraValue(extra, text);
  const said = new Set([text, ...splitListText(text)].map(plain));
  const options = (extra.options ?? []).filter((option) => said.has(plain(option)));
  return extra.several === true ? options.join(', ') || undefined : options[0];
}

/** A rest as people write it: "Short rest", "short" and `short-rest` are one. */
const rest = (name: string): string => plain(name).replace(/rest$/, '');

function usesOf({ properties }: ReadyAbility, recovery: readonly RecoveryButton[]): { max: number; used: number; reset: string | null } | null {
  const find = (role: RegExp): string => valueText([...properties].find(([key]) => role.test(key))?.[1]).trim();
  const max = parseNumberText(find(USES));
  if (max === null || !Number.isInteger(max) || max < 1 || max > MAX_USES) return null;
  const said = find(RESET);
  const button = said === '' ? undefined : recovery.find(({ id, name }) => plain(id) === plain(said) || rest(name) === rest(said));
  return { max, used: 0, reset: button?.id ?? null };
}

/** The ability as an item of a list shaped so; properties the list has no part for are left out, since nothing of the statblock would show them. */
export function readyAbilityItem(ability: ReadyAbility, shape: EntryShape | undefined, recovery: readonly RecoveryButton[]): FieldValue {
  const uses = shape?.counters === true ? usesOf(ability, recovery) : null;
  const parts = (shape?.extras ?? []).flatMap((extra): [string, FieldValue][] => {
    const property = [...ability.properties].find(([key]) => !(uses !== null && (USES.test(key) || RESET.test(key))) && (plain(key) === plain(extra.key) || plain(key) === plain(extra.label)));
    const value = property === undefined ? undefined : partValue(extra, property[1]);
    return value === undefined ? [] : [[extra.key, value]];
  });
  const item: FieldValue = { [entryNameKey(shape)]: ability.name, ...Object.fromEntries(parts), ...(ability.text !== '' && { [entryTextKey(shape)]: ability.text }) };
  return uses === null ? item : withEntryCounter(item, uses);
}
