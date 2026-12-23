import { abilityContent, bookLine, MAX_BOOK_TITLE, parseCounter, parseSheetRaw, sheetItemKeys, type AbilityComponent, type NamedAbility, type SheetCounter, type SheetRaw } from '../../protocol/index.ts';
import type { EntryShape, FieldValue } from '../../../statblocks/model/templateTypes';
import { isEmptyValue } from '../../../statblocks/values/emptyValue';
import { entryCounter } from '../../../statblocks/values/entryCounters';
import { entryName, entryText } from '../../../statblocks/values/entryValues';
import { abilityLink, shownAbilityName } from './abilityLinks.ts';
import { clippedLine } from './bookTexts.ts';
import { sheetTextOf } from './sheetTexts.ts';

/** What of a component names its abilities: the parts players are shown, and the keys its first list writes a name and a text under. */
export type AbilityNaming = Pick<AbilityComponent, 'parts' | 'nameKey' | 'textKey'>;

/** An ability's name (whole, as the note writes it, until it is read for the player), text and the values of its parts as one item of its list holds them, and what its name links. */
export interface EntryContent {
  readonly name: string;
  readonly text: string;
  readonly parts: Readonly<Record<string, SheetRaw>>;
  readonly link: string | null;
}

export function entryContent(item: FieldValue | undefined, shape: EntryShape | undefined, { parts }: Pick<AbilityNaming, 'parts'>): EntryContent {
  const record = item !== undefined && item !== null && typeof item === 'object' && !Array.isArray(item) ? item : {};
  const values = parts.flatMap((part): [string, SheetRaw][] => {
    const value = record[part.key] === undefined ? undefined : parseSheetRaw(record[part.key]);
    return value === undefined ? [] : [[part.key, value]];
  });
  const name = entryName(item, shape) ?? '';
  return { name, text: entryText(item, shape) ?? '', parts: Object.fromEntries(values), link: abilityLink(name) };
}

/**
 * An ability's name as its player's form starts from it: as the note writes it, cut to a line. A
 * link longer than a line is not carried at all, since half of it would be saved as the name: the
 * form then starts from the words shown, which keep the link when saved (`keepsName`).
 */
export function writtenName(written: EntryContent): string | null {
  return written.link === null ? clippedLine(written.name, MAX_BOOK_TITLE) ?? '' : bookLine(written.name, MAX_BOOK_TITLE, true);
}

/** The uses an ability carries itself, as far as a page takes them; null for none. */
export function shownUses(item: FieldValue | undefined, shape: EntryShape | undefined): SheetCounter | null {
  const row = entryCounter(item, shape);
  return row === null ? null : parseCounter({ ...row, name: shownAbilityName(row.name) });
}

/** The name an ability's player has of it: the one their form starts from, or for a list they only read the words it shows. */
function nameGiven(content: EntryContent, changes: boolean): string {
  return (changes ? writtenName(content) : null) ?? shownAbilityName(content.name) ?? '';
}

/** Whether a player sent an ability's name back as they were given it: the note then keeps its own, a link or a longer one. */
export const keepsName = (content: EntryContent, sent: string): boolean => nameGiven(content, true) === sent;

/** The key an ability of a list goes by with its player, and where its item stands in the stored list. */
export interface KeyedAbility {
  readonly key: string;
  readonly index: number;
}

/**
 * The abilities a list shows, each by the key its player names it by. A key is made of what they are
 * given of the ability and nothing else (`abilityContent`), by the page as well as here: a key of the
 * note they are not shown neither changes it nor can be told by it. `changes`: a list they may change,
 * whose items are read as written; one they only read is read as it shows.
 */
export function keyedAbilities(value: FieldValue | undefined, shape: EntryShape | undefined, naming: AbilityNaming, changes = true): KeyedAbility[] {
  const items = (Array.isArray(value) ? value : [value]).flatMap((item, index) => (item === undefined || isEmptyValue(item) ? [] : [{ item, index }]));
  const keys = sheetItemKeys(items.map(({ item }) => {
    const content = entryContent(item, shape, naming);
    const given: NamedAbility = { name: nameGiven(content, changes), text: sheetTextOf(content.text), parts: content.parts, counter: shownUses(item, shape) };
    return abilityContent(given, naming);
  }));
  return items.map(({ index }, at) => ({ key: keys[at] ?? String(index), index }));
}
