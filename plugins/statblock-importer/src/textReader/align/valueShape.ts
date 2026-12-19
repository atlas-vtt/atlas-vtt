/**
 * The shape of a value, for the position reading's second check: how long it is, how it ends and
 * whether it holds more than one sentence. A label's value shaped unlike nearly all of that label's
 * values in the book ("near, Self. DC 14. Fly" where the book's MV values read "near (climb)") has
 * likely run on into the next part of the statblock.
 */


export function valueShape(text: string): string {
  const value = text.trim();
  const length = value.length <= 12 ? 's' : value.length <= 40 ? 'm' : value.length <= 120 ? 'l' : 'x';
  const end = /\d$/.test(value) ? 'd' : /\)$/.test(value) ? ')' : /[.!?]$/.test(value) ? '.' : 'a';
  const sentences = /[.!?]\s+\p{Lu}/u.test(value) ? 'S' : '';
  // A short value also keeps its outline, so "+1, I -2" is told from the book's "+1".
  return `${length}${end}${sentences}${length === 's' ? `|${outline(value)}` : ''}`;
}

/** Letters and digits as one mark per run, spaces dropped, every other sign kept: "+1, I -2" is "+9,a-9". */
function outline(value: string): string {
  return value.replace(/\s+/g, '').replace(/\p{L}+/gu, 'a').replace(/\d+/g, '9');
}

/** Another lead-in after a sentence, ending in the book's own stop ("." for the SRD, ":" elsewhere). */
const LEAD = String.raw`[.!?]["')\u201d\u2019]?\s+["\u201c]?(?:\p{Lu}[\p{L}'\u2019-]*\s){0,4}\p{Lu}?[\p{L}'\u2019-]+(?:\s\([^)]{1,30}\))?`;
const LEAD_STOP = new RegExp(`${LEAD}\\.\\s+\\p{Lu}`, 'u');
const LEAD_COLON = /[.!?]["')\u201d\u2019]?\s+\p{Lu}[^.:!?\n]{0,40}:\s+\p{Lu}/u;

/**
 * An entry text that holds another entry's lead-in ("… magical origin. Dusk Bow: A Fairy Longbow")
 * or a numbered table row: two parts have run together.
 */
export function runsOn(desc: string, stop: '.' | ':' = '.'): boolean {
  if (/\n\n\d+\s/.test(desc)) return true;
  const lead = stop === ':' ? LEAD_COLON : LEAD_STOP;
  return lead.test(desc);
}

/**
 * Entries split where they should not be: an entry whose text stops mid-sentence before the next
 * entry ("… must Save Versus" / "Spell. If the save fails"), or a name that opens with a mark
 * rather than a word ("▶ Senses").
 */
export function splitWrongly(entries: readonly { readonly name: string; readonly desc: string }[]): boolean {
  return entries.some((entry, index) => !/^["'\u201c\u2018(]?[\p{L}\p{N}]/u.test(entry.name.trim())
    || (index < entries.length - 1 && entry.desc.trim() !== '' && !/[.!?:)"\u201d\u2019*]$/.test(entry.desc.trim())));
}
