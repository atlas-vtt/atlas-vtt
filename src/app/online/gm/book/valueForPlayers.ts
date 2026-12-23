import { withoutComments } from '../../../services/noteText/noteText';

/** What a comment, or an element of HTML that hides its words, begins with. */
const MAY_HIDE = /%%|<[a-z!?/]/i;

/** A text of a statblock without what the GM wrote for themselves (`withoutComments`); the very text where nothing is left out. */
export function textForPlayers(text: string, name: string): string {
  if (!MAY_HIDE.test(text)) return text;
  const shown = withoutComments(text, name);
  return shown === text.replace(/\r\n?/g, '\n').trim() ? text : shown;
}

/**
 * A value of a statblock as `textForPlayers` leaves its texts and its keys, at any depth. A list keeps
 * its places, by which its entries are told apart. The very value where nothing is left out. `name`:
 * what the GM's console calls it.
 */
export function valueForPlayers(value: unknown, name: string): unknown {
  if (typeof value === 'string') return textForPlayers(value, name);
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    const items = value.map((item: unknown) => valueForPlayers(item, name));
    return items.some((item, index) => item !== value[index]) ? items : value;
  }
  const entries = Object.entries(value).map(([key, item]) => [textForPlayers(key, name), valueForPlayers(item, name), key, item] as const);
  return entries.some(([key, item, oldKey, oldItem]) => key !== oldKey || item !== oldItem) ? Object.fromEntries(entries) : value;
}
