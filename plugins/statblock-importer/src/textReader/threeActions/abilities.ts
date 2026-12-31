import { leadingCost, withSigns } from './actionCost';
import { cut, type PlacedText } from './placedText';
import { MODIFIER, numberOf } from './printedNumbers';
import type { Entry } from './readValues';
import type { StatItem } from './statblockItems';

/** What a creature does: its attacks, its spells and its abilities, each as an entry of the template's lists. Pure. */

/** The brackets `text` opens with and where they close; `null` where it opens with none. */
function bracketsOf(text: string): { readonly inside: string; readonly to: number } | null {
  if (!text.startsWith('(')) return null;
  let depth = 0;
  for (let at = 0; at < text.length; at++) {
    if (text[at] === '(') depth++;
    if (text[at] === ')' && --depth === 0) return { inside: text.slice(1, at), to: at + 1 };
  }
  return null;
}

const listOf = (text: string): string[] => text.split(',').map((each) => each.trim()).filter(Boolean);

export const ATTACK = /^(?:melee|ranged)$/i;
const NAME_AND_BONUS = new RegExp(String.raw`^(.*?\p{L}.*?)\s*(${MODIFIER})(?:\s*\[[^\]]*\])?\s*`, 'su');
const DAMAGE = /^[,;]?\s*(?:Damage|Effect)\s*/;

/** "[one-action] shortsword +7 (agile, finesse), Damage 1d6+1 piercing"; `null` where it is not printed so. */
export function attackOf({ name, body }: StatItem): Entry | null {
  const { to, cost } = leadingCost(body.text);
  const rest = body.text.slice(to);
  const found = NAME_AND_BONUS.exec(rest);
  if (!found) return null;
  const after = rest.slice(found[0].length);
  const traits = bracketsOf(after);
  const tail = after.slice(traits?.to ?? 0);
  const damage = DAMAGE.exec(tail);
  if (!damage) return null;
  return {
    name: found[1]?.trim(), type: name, cost, bonus: found[2]?.replace(/\s/g, ''),
    traits: traits ? listOf(traits.inside) : null, damage: withSigns(tail.slice(damage[0].length)),
  };
}

const SPELLS = /\b(?:spells|rituals|cantrips|hexes)$/i;
const DIFFICULTY = new RegExp(String.raw`DC\s*(\d+)(?:,?\s*(?:attack|spell attack(?: roll)?)\s*(${MODIFIER}))?\s*[;,]?\s*`, 'i');

export const isSpells = ({ name, body }: StatItem): boolean => SPELLS.test(name) && /\bDC\s*\d|\b\d+(?:st|nd|rd|th)\b/.test(body.text);

/** "Occult Innate Spells DC 30, attack +22; 6th phantasmal calamity …". */
export function spellsOf({ name, body }: StatItem): Entry {
  const { text } = body;
  const found = DIFFICULTY.exec(text);
  const desc = found ? `${text.slice(0, found.index)}${text.slice(found.index + found[0].length)}` : text;
  return { name, dc: found ? numberOf(found[1] ?? '') : null, attack: found?.[2]?.replace(/\s/g, ''), desc: withSigns(desc.trim()) };
}

/** Words in brackets right after an ability's name that name its traits: a few in lower case, and no page to turn to. */
const TRAITS = /^\p{Ll}[\p{L}\u2019'-]*(?: [\p{L}\d\u2019'-]+){0,2}(?:, \p{Ll}[\p{L}\u2019'-]*(?: [\p{L}\d\u2019'-]+){0,2})*$/u;

/** An ability by its own name. `apart`: the list keeps an ability's cost and traits apart from its text. */
export function abilityOf({ name, body }: StatItem, apart: boolean): Entry {
  if (!apart) return { name, desc: withSigns(body.text) };
  const { to, cost } = leadingCost(body.text);
  const rest = cut(body, to).text;
  const traits = bracketsOf(rest);
  const own = traits && TRAITS.test(traits.inside) && !/^page \d/.test(traits.inside) ? traits : null;
  return { name, cost, traits: own ? listOf(own.inside) : null, desc: withSigns(rest.slice(own?.to ?? 0).replace(/^[\s;,:]+/, '')) };
}

/** Abilities a line of numbers only names ("65, fast healing 2 (page 359)"), each an entry with what stands in brackets as its text. */
export function namedOnly(mention: PlacedText): { readonly name: string; readonly desc: string } {
  const found = /^([^(]*)(\(.*\))?(.*)$/s.exec(mention.text);
  const name = (found?.[1] ?? mention.text).trim();
  return { name: `${name.slice(0, 1).toUpperCase()}${name.slice(1)}`, desc: `${found?.[2] ?? ''}${found?.[3] ?? ''}`.trim() };
}
