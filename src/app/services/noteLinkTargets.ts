import { markdownLinkAt } from './markdownLink';
import { decodeStatblockLinks } from './statblockLinks';

/** A `[[link]]`, embedded or not, whose target holds no bracket, bar or line break. */
const WIKI_LINK = /\[\[([^[\]|\n]+)(?:\|[^[\]\n]*)?\]\]/g;
/** A destination outside the vault (`https:`, `obsidian:`). */
const EXTERNAL = /^[a-z][a-z0-9+.-]*:/i;
const UNWRITABLE = /[[\]|\n]/;

/**
 * What the address of a Markdown link names in the vault, as a `[[link]]` would write it: escapes
 * read, a note's `.md` left out. Null for an address out of the vault and one no `[[link]]` can hold.
 */
export function linkAddressTarget(address: string): string | null {
  const written = address.trim();
  if (written === '' || EXTERNAL.test(written)) return null;
  let decoded = written;
  try {
    decoded = decodeURI(written);
  } catch {
    // An address with a stray `%` stays as written
  }
  const target = decoded.replace(/\.md(?=#|$)/i, '').trim();
  return target === '' || UNWRITABLE.test(target) ? null : target;
}

/**
 * What the links and embeds of a text name, each as it is written between a `[[link]]`'s brackets:
 * `[[links]]`, Markdown links and the links a bestiary encodes, in the order they stand. The one
 * reading of whose link is whose: what a player writes is recorded, and what the GM wrote is opened, by it.
 */
export function noteLinkTargets(text: string): string[] {
  if (!text.includes('[') && !text.includes('<STATBLOCK-')) return [];
  const plain = decodeStatblockLinks(text);
  const targets = [...plain.matchAll(WIKI_LINK)].map((found) => (found[1] ?? '').trim()).filter((target) => target !== '');
  for (let at = plain.indexOf('['); at >= 0; at = plain.indexOf('[', at + 1)) {
    const link = markdownLinkAt(plain, at);
    const target = link === null ? null : linkAddressTarget(link.address);
    if (target !== null) targets.push(target);
  }
  return [...new Set(targets)];
}
