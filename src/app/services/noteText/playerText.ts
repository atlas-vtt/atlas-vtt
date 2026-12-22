import { questEmbeds } from '../../online/protocol/questText.ts';
import { markdownLinkAt } from '../markdownLink';
import { withoutComments } from './noteText';
import { blockEnd, codeSpanEnd, fenceAt, noteLines } from './noteLines';

/** Where the links and embeds of a text lead for its readers. */
export interface TextLeads<Place> {
  /** The note a link opens; null where it opens none. */
  note(target: string): Place | null;
  /** Whether an embed's target is an image they may see. */
  image(target: string): boolean;
}

/** A note's text as a player reads it, and what the marks it now carries stand for. */
export interface PlayerText<Place> {
  readonly text: string;
  /** Where its links and embedded notes lead, by the target each is now written with. */
  readonly links: ReadonlyMap<string, Place>;
  /** The images it embeds, by the name each is now written with: the target the note wrote. */
  readonly images: ReadonlyMap<string, string>;
}

/** Stand where a piece of code was taken out while the links around it are read. */
const OPEN = '\uE010';
const CLOSE = '\uE011';
const HELD = /\uE010(\d+)\uE011/g;

/** `[[target]]` or `[[target|shown]]` from a `[[` on; a bracket within it is a part of the name. */
const WIKI = /\[\[(?!\[)((?:(?!\[\[)[^\n|])*?)(?:\|((?:(?!\[\[)[^\n])*?))?\]\]/y;
const WEB = /^(?:https?|mailto):/i;
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
/** An address of this computer or of an app on it, which holds the vault's name and paths. */
const LOCAL_ADDRESS = /\b(?:obsidian|file|app|capacitor):\/\/[^\s)>\]]*/gi;
/** A link's address set apart from its words (`[inn]: GM/Inn.md`), which no reader sees; a footnote is none. */
const DEFINITION = /^[ \t>]*(?:[-*+][ \t]+)?\[(?!\^)([^\]\n]+)\]:[ \t]*(?:\n[ \t>]*)?(?:<[^>\n]*>|\S+)(?:(?:[ \t]+|[ \t]*\n[ \t>]*)(?:"[^"\n]*"|'[^'\n]*'|\([^)\n]*\)))?[ \t]*$/gm;
/** What HTML shows without a word of its own, and what it never shows. */
const UNSHOWN_TAG = /<(script|style)\b[\s\S]*?(?:<\/\1\s*>|$)|<\/?(?:img|iframe|video|audio|source|track|embed|object|svg|path|link|meta|base)(?=[\s/>])(?:"[^"]*"|'[^']*'|[^"'<>])*>/gi;
const TAG = /<(\/?[a-z][a-z0-9-]*)(?=[\s/])((?:"[^"]*"|'[^']*'|[^"'<>])*)>/gi;

/** What a link shows that says no words of its own, as Obsidian shows it: the note's name, then the heading. */
function linkWords(target: string): string {
  const [path = '', ...headings] = target.split('#');
  const name = (path.split('/').pop() ?? '').replace(/\.md$/i, '');
  return [name, ...headings].map((part) => part.trim()).filter((part) => part !== '').join(' > ');
}

function decoded(address: string): string {
  try {
    return decodeURIComponent(address);
  } catch {
    return address;
  }
}

/** Where each bracket of a text that closes on its paragraph closes, by where it opens. */
function closingBrackets(text: string): ReadonlyMap<number, number> {
  const closes = new Map<number, number>();
  let open: number[] = [];
  for (let at = 0; at < text.length; at += 1) {
    if (text[at] === '\\') at += 1;
    else if (text[at] === '\n' && text[at + 1] === '\n') open = [];
    else if (text[at] === '[') open.push(at);
    else if (text[at] === ']') {
      const from = open.pop();
      if (from !== undefined) closes.set(from, at);
    }
  }
  return closes;
}

/** The longest address of a link that is read as one, in characters; a longer one is no link and still taken out. */
const MAX_ADDRESS = 4096;

/** The address after a link's words, `(` first, with where it ends; null address for one that cannot be read, which is no link but may still hold a path. */
function addressAt(text: string, at: number): { readonly address: string | null; readonly end: number } | null {
  if (text[at] !== '(') return null;
  const [paragraph = ''] = text.slice(at, at + MAX_ADDRESS).split('\n\n', 1);
  const link = markdownLinkAt(`[]${paragraph.replaceAll('\n', ' ')}`, 0);
  if (link !== null) return { address: link.address, end: at + link.end - 2 };
  const close = text.indexOf(')', at);
  return close < 0 ? null : { address: null, end: close + 1 };
}

/** The tags of a text without what their attributes name; a checkbox keeps what makes it one. */
const withoutAttributes = (text: string): string => text.replace(UNSHOWN_TAG, '').replace(TAG, (_whole, name: string, attributes: string) => {
  if (name.toLowerCase() !== 'input' || !/\btype\s*=\s*["']?checkbox\b/i.test(attributes)) return `<${name}>`;
  return `<input type="checkbox"${/(?:^|\s)checked(?=[\s=/]|$)/i.test(attributes) ? ' checked' : ''}>`;
});

/** Rewrites the links of one text: in `code` each is its words, as code opens nothing. */
class LinkRewrite<Place extends { readonly path: string; readonly heading: string | null }> {
  readonly links = new Map<string, Place>();
  readonly images = new Map<string, string>();
  private readonly known = new Map<string, string>();
  private readonly references = new Set<string>();

  constructor(private readonly leads: TextLeads<Place>, private readonly mostImages: number) {}

  /** A text without its addresses set apart, whose names are kept: a link by one of them is its words. */
  withoutDefinitions(text: string): string {
    return text.replace(DEFINITION, (_whole, name: string) => {
      this.references.add(name.trim().toLowerCase());
      return '';
    });
  }

  rewritten(text: string, code: boolean): string {
    const closes = closingBrackets(text);
    let read = '';
    let from = 0;
    for (let at = text.indexOf('['); at >= 0; at = text.indexOf('[', Math.max(at + 1, from))) {
      const embed = at > from && text[at - 1] === '!';
      const found = this.linkAt(text, at, closes.get(at), embed, code);
      if (found === null) continue;
      read += text.slice(from, embed ? at - 1 : at) + found.written;
      from = found.end;
    }
    return read + text.slice(from);
  }

  private linkAt(text: string, at: number, close: number | undefined, embed: boolean, code: boolean): { readonly written: string; readonly end: number } | null {
    WIKI.lastIndex = at;
    const wiki = WIKI.exec(text);
    // Its words may hold a link of their own, which moves the pattern on
    const wikiEnd = WIKI.lastIndex;
    if (wiki !== null) return { written: this.written((wiki[1] ?? '').replace(/\\$/, '').trim(), this.rewritten(wiki[2]?.trim() ?? '', code), embed, code), end: wikiEnd };
    if (close === undefined) return null;
    const words = text.slice(at + 1, close);
    const found = addressAt(text, close + 1);
    const shown = (): string => this.rewritten(words, code);
    if (found === null) {
      const label = /^\[([^\]\n]*)\]/.exec(text.slice(close + 1, close + 1 + 200));
      if (!this.references.has((label?.[1]?.trim() || words.trim()).toLowerCase())) return null;
      return { written: embed ? '' : shown(), end: close + 1 + (label?.[0].length ?? 0) };
    }
    const { address, end } = found;
    if (address !== null && WEB.test(address)) return { written: embed ? text.slice(at - 1, end) : `[${shown()}](${address})`, end };
    if (address === null || SCHEME.test(address)) return { written: embed ? '' : shown(), end };
    return { written: this.written(decoded(address).trim(), embed ? words : shown(), embed, code), end };
  }

  /** A link to a file of the vault as a mark that names nothing of it: its words alone where it opens nothing. */
  private written(target: string, words: string, embed: boolean, code: boolean): string {
    const [path = ''] = target.split('#', 1);
    const image = embed && !code && this.leads.image(path.trim());
    if (image) return this.imageMark(target, words);
    const place = code ? null : this.leads.note(target.replace(/\.md(?=#|$)/i, ''));
    if (embed) return place === null ? '' : `![[${this.markOf(place)}]]`;
    const plain = words.replace(/!?\[\[[^\]]*\]\]/g, '').trim() || linkWords(target);
    return place === null ? words.trim() || plain : `[[${this.markOf(place)}|${plain.replace(/[[\]|\n]/g, ' ')}]]`;
  }

  private imageMark(target: string, words: string): string {
    const { width = null, height = null } = questEmbeds(`![[x|${words.replace(/[[\]\n]/g, '')}]]`)[0] ?? {};
    const size = width === null ? '' : `|${width}${height === null ? '' : `x${height}`}`;
    const key = `${target}${size}`;
    const name = this.known.get(key) ?? (this.images.size < this.mostImages ? `image-${this.images.size + 1}` : null);
    if (name === null) return '';
    this.known.set(key, name);
    this.images.set(name, target);
    return `![[${name}${size}]]`;
  }

  private markOf(place: Place): string {
    const key = `${place.path}\n${place.heading ?? ''}`;
    const mark = this.known.get(key) ?? `#${this.links.size + 1}`;
    this.known.set(key, mark);
    this.links.set(mark, place);
    return mark;
  }
}

/** A text with each piece of code in it taken out, and what was. */
function withoutCode(text: string): { readonly text: string; readonly codes: readonly string[] } {
  const codes: string[] = [];
  let read = '';
  let from = 0;
  const hold = (start: number, end: number): void => {
    read += `${text.slice(from, start)}${OPEN}${codes.length}${CLOSE}`;
    codes.push(text.slice(start, end));
    from = end;
  };
  const lines = noteLines(text);
  for (let index = 0; index < lines.length;) {
    const fenced = fenceAt(text, lines, index);
    if (fenced !== null) hold(fenced.fence.from, fenced.fence.to);
    const next = fenced?.next ?? blockEnd(text, lines, index);
    const end = fenced === null ? lines[next - 1]?.to ?? text.length : 0;
    for (let at = text.indexOf('`', lines[index]?.at ?? end); at >= 0 && at < end;) {
      const span = text[at - 1] === '\\' ? { marks: 1, end: null } : codeSpanEnd(text, at, end);
      if (span.end !== null) hold(at, span.end);
      at = text.indexOf('`', span.end ?? at + span.marks);
    }
    index = next;
  }
  return { text: read + text.slice(from), codes };
}

/**
 * A note's text (`noteTextForPlayers`) as a player is sent it, naming no file, folder or address of
 * the vault. A link that opens a note for them keeps its words and gets a number for its target; any
 * other is its words alone, whether its note exists or not, and an embed of what they may not read is
 * left out. An image gets a number for a name. In code a link is its words. Tags of HTML lose their
 * attributes, and the addresses Markdown sets apart from their links are left out.
 */
export function playerText<Place extends { readonly path: string; readonly heading: string | null }>(written: string, leads: TextLeads<Place>, mostImages: number): PlayerText<Place> {
  const { text, codes } = withoutCode(written.replace(/[\uE010\uE011]/g, ''));
  const rewrite = new LinkRewrite(leads, mostImages);
  const local = (part: string): string => part.replace(LOCAL_ADDRESS, '');
  const linked = local(rewrite.rewritten(rewrite.withoutDefinitions(withoutAttributes(text)), false));
  const whole = linked.replace(HELD, (_whole, index: string) => local(rewrite.rewritten(codes[Number(index)] ?? '', true)));
  return { text: whole.trim(), links: rewrite.links, images: rewrite.images };
}

/** A line of a note (its title, a heading) as a player reads it: its comments out, each link its words. */
export function playerLine(text: string): string {
  return playerText(withoutComments(text), { note: () => null, image: () => false }, 0).text;
}
