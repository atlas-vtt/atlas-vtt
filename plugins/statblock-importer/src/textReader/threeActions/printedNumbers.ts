/** Numbers as statblocks of this kind print them. Pure. */

/** "+7", "–1", "+ 17": the number, or `null` where the text is none. */
export function numberOf(text: string): number | null {
  const found = /^([+\-\u2013\u2212]?)\s*(\d+)$/.exec(text.trim());
  if (!found) return null;
  const value = Number(found[2]);
  return found[1] && found[1] !== '+' && value !== 0 ? -value : value;
}

/** A modifier as it is printed. */
export const MODIFIER = String.raw`[+\-\u2013\u2212]\s?\d+`;

/** `text` cut at `separator` where it stands outside brackets. */
export function partsOf(text: string, separator: ',' | ';'): { readonly from: number; readonly to: number }[] {
  const parts: { from: number; to: number }[] = [];
  let depth = 0;
  let from = 0;
  for (let at = 0; at <= text.length; at++) {
    const char = text[at];
    if (char === '(' || char === '[') depth++;
    else if (char === ')' || char === ']') depth = Math.max(0, depth - 1);
    else if (at === text.length || (char === separator && depth === 0)) {
      if (text.slice(from, at).trim()) parts.push({ from, to: at });
      from = at + 1;
    }
  }
  return parts;
}
