import { decodedAddress, namesPlace, WEB_ADDRESS } from './addresses';

let told = false;

/**
 * The last look at a text before it leaves: without the lines in which one of `secrets` stands. What
 * wrote the text left them all out already, so a line found here is a mistake of Atlas's, which the
 * GM's console is told of once and without its words.
 */
export function withoutLinesOf(text: string, secrets: Iterable<string>): string {
  const found = [...new Set(secrets)].filter((secret) => text.includes(secret));
  if (found.length === 0) return text;
  if (!told) console.warn('[Atlas] A line of a note was left out for players: it still held something of the GM\'s. Please report this.');
  told = true;
  return text.split('\n').filter((line) => !found.some((secret) => line.includes(secret))).join('\n');
}

/** Whatever may be an address in a text, found without reading the text: what a link's marks open, what a label is set apart with. */
const ADDRESSES: readonly RegExp[] = [/\[\[([^\][|\n]+)/g, /\]\(\s*<?([^)>\n]+)/g, /\]:\s*<?([^\s>]+)/g];
const TAG = /<[a-z][^<>]*/gi;
const VALUE = /=\s*(?:"([^"]+)"|'([^']+)'|([^\s"']+))/g;

function* addressesIn(text: string): Generator<string> {
  for (const pattern of ADDRESSES) for (const [, address = ''] of text.matchAll(pattern)) yield address;
  for (const [tag] of text.matchAll(TAG)) for (const [, double, single, bare] of tag.matchAll(VALUE)) yield double ?? single ?? bare ?? '';
}

/** The shortest address looked for; a shorter one (`a/b`) is a word like any other. */
const SHORTEST = 5;

/** The places of the vault a note names in its links, embeds and tags, as they would stand in a text that gave one away. */
export function placesNamedIn(text: string): Set<string> {
  const places = new Set<string>();
  for (const address of addressesIn(text)) {
    if (WEB_ADDRESS.test(address)) continue;
    // Where the marks around it are torn, an address may have caught what stands after it
    for (const written of [address, decodedAddress(address), address.split(/[[\]`"'|<>]/, 1)[0] ?? '']) {
      const [path = ''] = written.split('#', 1);
      const place = path.replace(/\\$|\s+["'(].*$/s, '').trim().replace(/(\/.*)\.md$/i, '$1');
      if (place.length >= SHORTEST && namesPlace(place)) places.add(place);
    }
  }
  return places;
}
