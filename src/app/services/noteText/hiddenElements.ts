import { openLinkAt } from './brackets';
import type { Findings } from './findings';
import { TAG, tagEnd, WEB_LINK } from './surroundings';

/** Elements whose content no page shows, or shows only where it cannot show the element. */
const UNSHOWN = /^(?:script|style|template|iframe|object|svg|math|title|head|textarea|select|datalist|audio|video|canvas|map|noscript|noembed|noframes|xmp)$/i;
/** Elements without content. */
export const NO_CONTENT = /^(?:area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/i;
const TAG_NAME = /<([a-z][a-z0-9:_.-]*)(?=[\s/>]|$)/iy;
const BLANK_LINE = /\n[ \t>]*\n/g;
/** What a browser reads as a comment, or as nothing. */
const NO_TAG = /<(?:[!?]|\/(?![a-z]))[^<>]*>/iy;
const NO_TAG_BEGINS = /<[!?][a-z[]/iy;
/** What hides an element where it stands in its tag. */
const HIDES = /\bhidden\b|(?:display|visibility|opacity|font-size)\s*:/gi;
const STYLE_HIDES = /display\s*:\s*none|visibility\s*:\s*(?:hidden|collapse)|(?:opacity|font-size)\s*:\s*0(?![.\d]*[1-9])/i;
/** What may stand for any letter of a style, or part its words. */
const STYLE_IN_DOUBT = /[&\\]|\/\*/;
/** What may hold an end tag that ends nothing, or make one of what looks like none. */
const NOT_WORDS = /[`$\\]|~~~|%%|<!--/;

/** What of a paragraph may stand before a span of code that nobody reads otherwise: words, and code whose backticks end on its line. Three may begin a fence. */
const BEFORE_CODE = /^(?:[^`<$\\]|(``?)[^`\n]+\1(?!`))*?(``?)$/;

/** Whether the `<` at `at` begins a tag that is all a span of code holds (`` `<canvas>` ``): the name of a tag there, and no tag. */
function isNamedInCode(text: string, start: number, at: number): boolean {
  const end = text[at - 1] === '`' ? tagEnd(text, at) : null;
  if (end === null) return false;
  let from = text.lastIndexOf('\n', at) + 1;
  while (from > start && !/^[ \t>]*$/.test(text.slice(text.lastIndexOf('\n', from - 2) + 1, from - 1))) from = text.lastIndexOf('\n', from - 2) + 1;
  const marks = BEFORE_CODE.exec(text.slice(Math.max(from, start), at))?.[2];
  return marks !== undefined && text.startsWith(marks, end) && text[end + marks.length] !== '`';
}

type Hiding = 'shown' | 'hidden' | 'in doubt';

function hidingOf(name: string, attributes: string): Hiding {
  if (UNSHOWN.test(name)) return 'hidden';
  let hiding: Hiding = 'shown';
  for (const [, key = '', value = ''] of attributes.matchAll(/([^\s"'<>/=]+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s"']+))?/g)) {
    const written = value.replace(/^["']|["']$/g, '').trim();
    if (/^hidden$/i.test(key) || (/^type$/i.test(key) && /^hidden$/i.test(written)) || (/^style$/i.test(key) && STYLE_HIDES.test(written))) return 'hidden';
    if (/^(?:style|type)$/i.test(key) && STYLE_IN_DOUBT.test(written)) hiding = 'in doubt';
  }
  return hiding;
}

/** Where the element `name` ends whose content begins at `at`; null where its content holds a tag of its own name, or anything that may take its end tag apart. */
function elementEnd(text: string, name: string, at: number): number | null {
  const own = new RegExp(`<(/?)${name.replaceAll('.', '\\.')}(?![a-z0-9:_.-])`, 'gi');
  own.lastIndex = at;
  const close = own.exec(text);
  if (close?.[1] !== '/') return null;
  const content = text.slice(at, close.index);
  if (NOT_WORDS.test(content) || openLinkAt(content) >= 0) return null;
  for (let tag = content.search(/<[a-z/!?]/i); tag >= 0;) {
    const end = tagEnd(content, tag);
    if (end === null) return null;
    const next = content.slice(end).search(/<[a-z/!?]/i);
    tag = next < 0 ? -1 : end + next;
  }
  const end = /\s*>/y;
  end.lastIndex = own.lastIndex;
  return end.test(text) ? end.lastIndex : null;
}

/** What a page makes of the `<` at a place: where to read on, and whether what stands up to there is hidden. */
interface Reading {
  readonly end: number;
  readonly hidden: boolean;
}

class ElementReader {
  /** Where each pattern is found next, looked for once until it is passed. */
  private readonly ahead = new Map<string, number>();

  constructor(private readonly text: string, private readonly hidden: Uint8Array) {}

  /** What the `<` at `at` begins; null where that is in doubt. */
  read(at: number): Reading | null {
    const { text } = this;
    const words = { end: at + 1, hidden: false };
    if (text.startsWith('<!--', at) || this.endOf(WEB_LINK, at) !== null) return words;
    TAG_NAME.lastIndex = at;
    const name = TAG_NAME.exec(text)?.[1];
    if (this.hidden[at] === 1) return name === undefined || !this.endsInSight(name, at) ? words : null;
    const nothing = this.endOf(NO_TAG, at);
    if (nothing !== null) return { end: nothing, hidden: true };
    if (this.endOf(NO_TAG_BEGINS, at) !== null) return null;
    return name === undefined ? words : this.readElement(name, at);
  }

  private readElement(name: string, at: number): Reading | null {
    const { text } = this;
    TAG.lastIndex = at;
    const tag = TAG.exec(text);
    if (tag === null) return UNSHOWN.test(name) || this.next(HIDES, at) < this.next(BLANK_LINE, at) ? null : { end: at + 1, hidden: false };
    const hiding = hidingOf(name, tag[2] ?? '');
    if (hiding !== 'hidden') return hiding === 'shown' ? { end: at + 1, hidden: false } : null;
    const tagEnds = at + tag[0].length;
    if (NO_CONTENT.test(name)) return { end: tagEnds, hidden: true };
    const end = tag[3] === '/' ? null : elementEnd(text, name, tagEnds);
    return end === null ? null : { end, hidden: true };
  }

  /** Whether the tag `name` at `at`, in a block that is hidden, hides something that ends after that block. */
  private endsInSight(name: string, at: number): boolean {
    TAG.lastIndex = at;
    if (NO_CONTENT.test(name) || hidingOf(name, TAG.exec(this.text)?.[2] ?? '') === 'shown') return false;
    const end = this.next(new RegExp(`</${name.replaceAll('.', '\\.')}(?![a-z0-9:_.-])`, 'gi'), at);
    return end !== Infinity && this.hidden[end] === 0;
  }

  private endOf(pattern: RegExp, at: number): number | null {
    pattern.lastIndex = at;
    return pattern.test(this.text) ? pattern.lastIndex : null;
  }

  private next(pattern: RegExp, at: number): number {
    const known = this.ahead.get(pattern.source) ?? -1;
    if (known >= at) return known;
    pattern.lastIndex = at;
    const found = pattern.exec(this.text)?.index ?? Infinity;
    this.ahead.set(pattern.source, found);
    return found;
  }
}

/** Hides what a page never shows of a note's HTML, up to the first element of which that is in doubt: elements that hide their content, what a browser reads as a comment. */
export function hideElements(text: string, start: number, findings: Findings): void {
  const reader = new ElementReader(text, findings.hidden);
  for (let at = text.indexOf('<', start); at >= 0 && at < findings.doubtFrom;) {
    const reading = reader.read(at) ?? (isNamedInCode(text, start, at) ? { end: at + 1, hidden: false } : null);
    if (reading === null) return findings.inDoubt(at, 'an element of HTML that hides its words');
    if (reading.hidden) findings.hide(at, reading.end);
    at = text.indexOf('<', reading.end);
  }
}
