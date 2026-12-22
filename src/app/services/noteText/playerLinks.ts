import { questEmbeds } from '../../online/protocol/questText.ts';
import { addressAt, decodedAddress, namesPlace, plainName, SCHEME, WEB_ADDRESS } from './addresses';
import { bracketsOf, type Brackets } from './brackets';
import { codeIn } from './codeSpans';
import { labelKey } from './playerTags';

/** A note a link leads to, or a heading of it. */
export interface TextPlace {
  readonly path: string;
  readonly heading: string | null;
}

/** Where the links and embeds of a text lead for its readers. */
export interface TextLeads<Place> {
  /** The note a link opens; null where it opens none. */
  note(target: string): Place | null;
  /** Whether an embed's target is an image they may see. */
  image(target: string): boolean;
}

/** Links stand in links' words no deeper than this in anything a person writes; what stands deeper is left out. */
const DEEPEST = 12;
/** What a link that nothing closes names, up to its words. */
const UNCLOSED = /\[\[[^[\]|\n]*\|/y;
const NEXT = /\[|\](?=\()/g;

/** What a link shows that says no words of its own: the note's name, then the heading. */
function linkWords(target: string): string {
  const [path = '', ...headings] = target.split('#');
  return [plainName(path), ...headings].map((part) => part.trim()).filter((part) => part !== '').join(' > ');
}

/** A link or an embed as it was read: where it leads, its words as written and where they stand, and where it ends. */
interface ReadLink {
  readonly target: string;
  readonly from: number;
  readonly to: number;
  readonly end: number;
}

/**
 * Writes a text out with its links and embeds rewritten: everything between the brackets of one is
 * read, and only its words, a number for its note or a name for its image are written. A link within
 * code, or within the words of one that opens a note, is its words alone.
 */
export class LinkWriter<Place extends TextPlace> {
  readonly links = new Map<string, Place>();
  readonly images = new Map<string, string>();
  private readonly known = new Map<string, string>();
  private readonly brackets: Brackets;
  private readonly code: Uint8Array;

  constructor(private readonly text: string, private readonly labels: ReadonlySet<string>, private readonly leads: TextLeads<Place>, private readonly mostImages: number) {
    this.brackets = bracketsOf(text);
    this.code = codeIn(text);
  }

  write(): string {
    return this.written(0, this.text.length, true, 0);
  }

  /** The text from `from` to `to`; `open`: whether a link in it may open a note. */
  private written(from: number, to: number, open: boolean, depth: number): string {
    if (depth > DEEPEST) return '';
    const { text } = this;
    let read = '';
    let kept = from;
    const next = new RegExp(NEXT);
    next.lastIndex = from;
    for (let found = next.exec(text); found !== null && found.index < to; found = next.exec(text)) {
      const at = found.index;
      const embed = at > kept && text[at - 1] === '!';
      const piece = found[0] === '[' ? this.linkAt(at, to, embed, open && this.code[at] === 0, depth) : this.strayAddress(at, to);
      if (piece === null) continue;
      read += text.slice(kept, embed ? at - 1 : at) + piece.written;
      kept = piece.end;
      next.lastIndex = kept;
    }
    return read + text.slice(kept, to);
  }

  /** What is written for the link or embed whose bracket stands at `at`, with where it ends; null where none begins there. */
  private linkAt(at: number, to: number, embed: boolean, open: boolean, depth: number): { readonly written: string; readonly end: number } | null {
    const { text } = this;
    const wiki = this.wikiAt(at, to);
    if (wiki !== null) return { written: this.link(wiki, embed, open, depth), end: wiki.end };
    UNCLOSED.lastIndex = at;
    if (UNCLOSED.test(text)) return { written: '', end: UNCLOSED.lastIndex };
    const close = this.brackets.single.get(at);
    if (close === undefined || close >= to) return null;
    const words = { from: at + 1, to: close };
    const shown = (): string => (embed ? '' : this.written(words.from, words.to, open, depth + 1));
    const found = addressAt(text, close + 1);
    if (found === null || found.end > to) return this.labelled(words, shown, to);
    const { address, end } = found;
    if (address !== null && WEB_ADDRESS.test(address)) return { written: embed ? '' : `[${shown()}](${/[\s()]/.test(address) ? `<${address}>` : address})`, end };
    if (address === null || SCHEME.test(address)) return { written: shown(), end };
    return { written: this.link({ target: decodedAddress(address).trim(), ...words, end }, embed, open, depth), end };
  }

  /** The `[[target|words]]` whose brackets open at `at`. */
  private wikiAt(at: number, to: number): ReadLink | null {
    const close = this.brackets.double.get(at);
    if (close === undefined || close + 2 > to) return null;
    const inner = this.text.slice(at + 2, close);
    const bar = inner.indexOf('|');
    const target = (bar < 0 ? inner : inner.slice(0, bar)).replace(/\\$/, '').trim();
    if (target.includes('[[') || target.includes('](')) return null;
    return { target, from: bar < 0 ? close : at + 2 + bar + 1, to: close, end: close + 2 };
  }

  /** What is written for words whose address is set apart from them (`[words][label]`, `[label]`), which names none. */
  private labelled(words: { readonly from: number; readonly to: number }, shown: () => string, to: number): { readonly written: string; readonly end: number } | null {
    // Followed by a colon it is set apart itself (`withoutAddresses`)
    if (this.text[words.to + 1] === ':') return null;
    const own = this.text.slice(words.from, words.to);
    const label = /^\[([^\][]*)\]/.exec(this.text.slice(words.to + 1, Math.min(to, words.to + 1001)));
    const key = labelKey(label?.[1] ?? '') || labelKey(own);
    // An address set apart further off in the note than the part that is read still tells itself by a label that names a place
    if (!this.labels.has(key) && !(label !== null && namesPlace(label[1] ?? ''))) return null;
    return { written: shown(), end: words.to + 1 + (label?.[0].length ?? 0) };
  }

  /** An address after words whose bracket nothing opens: no link, yet it may name a place. One a backslash sets off as words is taken for an address only where it does. */
  private strayAddress(at: number, to: number): { readonly written: string; readonly end: number } | null {
    const found = addressAt(this.text, at + 1);
    if (found === null || found.end > to) return null;
    const address = found.address ?? this.text.slice(at + 2, found.end - 1);
    return WEB_ADDRESS.test(address) || (this.text[at - 1] === '\\' && !namesPlace(address)) ? null : { written: ']', end: found.end };
  }

  /** A link to a file of the vault as a mark that names nothing of it: its words alone where it opens nothing. */
  private link({ target, from, to }: ReadLink, embed: boolean, open: boolean, depth: number): string {
    const [path = ''] = target.split('#', 1);
    if (embed && open && this.leads.image(path.trim())) return this.imageMark(target, this.text.slice(from, to));
    const place = open ? this.leads.note(target.replace(/\.md(?=#|$)/i, '')) : null;
    if (embed) return place === null ? '' : `![[${this.markOf(place)}]]`;
    const own = this.written(from, to, open && place === null, depth + 1).trim();
    const words = own === '' || own === target || own === target.replace(/\.md$/i, '') ? linkWords(target) : own;
    return place === null ? words : `[[${this.markOf(place)}|${words.replace(/[[\]|\n]/g, ' ')}]]`;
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
