import { textForPlayers } from '../../../services/noteText/noteText';

/**
 * A value of a statblock as `textForPlayers` leaves its texts and its keys, at any depth. A list keeps
 * its places, by which its entries are told apart; a row named by a comment alone goes. The very value where nothing is left out. `name`:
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
  if (!entries.some(([key, item, oldKey, oldItem]) => key !== oldKey || item !== oldItem)) return value;
  return Object.fromEntries(entries.filter(([key, , oldKey]) => key !== '' || oldKey === ''));
}
