import { markdownLinkAt } from '../services/markdownLink';
import { linkAddressTarget } from '../services/noteLinkTargets';
import type { NotePlace } from '../online/gm/book/noteLinkGate.ts';
import { isImagePath } from './questImages';

/** A note's text as a player reads it, and what the marks it now carries stand for. */
export interface PlayerText {
  readonly text: string;
  /** Where its links and embedded notes lead, by the target each is now written with. */
  readonly links: ReadonlyMap<string, NotePlace>;
  /** The images it embeds, by the name each is now written with: the target the note wrote. */
  readonly images: ReadonlyMap<string, string>;
}

const FENCE = /^\s*(?:>\s*)*(`{3,}|~{3,})\s*([^\s`]*)/;

/**
 * A text without the fenced blocks a plugin reads (one that names a language: a statblock, a query, an
 * encounter): Obsidian shows what the plugin makes of them, and never the values they are written with.
 */
export function withoutPluginBlocks(text: string): string {
  const kept: string[] = [];
  let open: { readonly mark: string; readonly dropped: boolean } | null = null;
  for (const line of text.split('\n')) {
    const fence = FENCE.exec(line);
    const mark = fence?.[1] ?? '';
    if (open === null) {
      if (mark !== '') open = { mark, dropped: fence?.[2] !== '' };
      if (open?.dropped !== true) kept.push(line);
      continue;
    }
    if (!open.dropped) kept.push(line);
    if (mark.startsWith(open.mark) && fence?.[2] === '') open = null;
  }
  return kept.join('\n');
}

const CODE = /(`+)[^\n]+?\1/g;
/** `[[target|shown]]`, embedded or not. */
const WIKI = /(!?)\[\[([^[\]|\n]+)(?:\|([^[\]\n]*))?\]\]/g;

/** What a link shows that says no words of its own, as Obsidian shows it: the note's name, then the heading. */
function linkWords(target: string): string {
  const [path = '', ...headings] = target.split('#');
  const name = (path.split('/').pop() ?? '').replace(/\.md$/i, '');
  return [name, ...headings].map((part) => part.trim()).filter((part) => part !== '').join(' > ');
}

/** A text's Markdown links and embeds to files of the vault as the `[[links]]` they stand for; one out of the vault stays as written. */
function asWikiLinks(text: string): string {
  let read = '';
  let from = 0;
  for (let at = text.indexOf('['); at >= 0; at = text.indexOf('[', at + 1)) {
    const link = markdownLinkAt(text, at);
    const target = link === null ? null : linkAddressTarget(link.address);
    if (link === null || target === null) continue;
    read += `${text.slice(from, at)}[[${target}|${link.words.replace(/[[\]]/g, '')}]]`;
    from = link.end;
    at = link.end - 1;
  }
  return read + text.slice(from);
}

/**
 * A note's text (its comments out already) as a player is sent it: without the blocks plugins read,
 * and with each link and embed written as a mark that names nothing of the vault. A link that opens
 * a note for them (`placeOf`) keeps its words and gets a number for its target; any other is its
 * words alone, and an embed of what they may not read is left out. An image gets a number for a name.
 */
export function playerText(text: string, placeOf: (target: string) => NotePlace | null): PlayerText {
  const links = new Map<string, NotePlace>();
  const known = new Map<string, string>();
  const images = new Map<string, string>();
  const markOf = (place: NotePlace): string => {
    const key = `${place.path}\n${place.heading ?? ''}`;
    const mark = known.get(key) ?? `#${known.size + 1}`;
    known.set(key, mark);
    links.set(mark, place);
    return mark;
  };
  const marked = (words: string): string => asWikiLinks(words).replace(WIKI, (_whole, embed: string, written: string, alias: string | undefined) => {
    const target = written.trim();
    const shown = alias?.trim() || linkWords(target);
    if (embed !== '' && isImagePath(target.split('#', 1)[0] ?? '')) {
      const name = `image-${images.size + 1}`;
      images.set(name, target);
      return alias === undefined ? `![[${name}]]` : `![[${name}|${alias}]]`;
    }
    const place = placeOf(target);
    if (place === null) return embed === '' ? shown : '';
    return embed === '' ? `[[${markOf(place)}|${shown}]]` : `![[${markOf(place)}]]`;
  });
  let read = '';
  let from = 0;
  const plain = withoutPluginBlocks(text);
  for (const code of plain.matchAll(CODE)) {
    read += marked(plain.slice(from, code.index)) + code[0];
    from = code.index + code[0].length;
  }
  return { text: read + marked(plain.slice(from)), links, images };
}
