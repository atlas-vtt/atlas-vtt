/** The signs of what an ability costs, as the pages' symbol font names them and as Atlas's template writes them. Pure. */

const SIGNS: Readonly<Record<string, string>> = { one: '\u25c6', two: '\u25c6\u25c6', three: '\u25c6\u25c6\u25c6', free: '\u25c7' };
const NAMED = /\[(?:(one|two|three|free)[- ]actions?|reaction)\]/gi;
const LEADING = /^(?:\[(?:(?:one|two|three|free)[- ]actions?|reaction)\](?:\s*(?:to|or)\s*(?=\[))?\s*)+/i;

/** `text` with a sign for every cost the symbol font names. */
export const withSigns = (text: string): string => text.replace(NAMED, (_named, count: string | undefined) => (count ? SIGNS[count.toLowerCase()] ?? '' : '\u21ba'));

/** How far the cost a text opens with reaches, and its signs; 0 and none where it opens with none. */
export function leadingCost(text: string): { readonly to: number; readonly cost: string | null } {
  const named = LEADING.exec(text)?.[0] ?? '';
  return { to: named.length, cost: named ? withSigns(named).trim() : null };
}
