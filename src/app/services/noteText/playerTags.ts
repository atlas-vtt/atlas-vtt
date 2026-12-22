import { addressAt, namesFile } from './addresses';

/** What goes on over a line break within a paragraph, past the quote marks of its next line. */
const ON = '[ \\t]*(?:\\n[ \\t>]*)?';
/** A line's quote and list marks. */
const MARKS = '^((?:[ \\t]*(?:>|(?:[-*+]|\\d{1,9}[.)])(?=[ \\t])))*[ \\t]*)';
const LABEL = '\\[(?!\\^)((?:\\\\.|[^\\[\\]\\\\\\n]|\\n(?![ \\t>]*\\n))+)\\]:';
const inside = (end: string): string => `(?:\\\\.|[^\\\\\\n${end}]|\\n(?![ \\t>]*\\n))*`;
const TITLE = `(?:"${inside('"')}"|'${inside("'")}'|\\(${inside(')')}\\))`;
/** An address set apart from the links that lead there (`[inn]: GM/Inn.md "title"`), which no reader sees; a footnote is none. */
const DEFINITION = new RegExp(`${MARKS}${LABEL}${ON}(?:<[^<>\\n]*>|[^\\s<]\\S*)(?:(?:[ \\t]+|[ \\t]*\\n[ \\t>]*)${TITLE})?[ \\t]*(?=\\n|$)`, 'gm');
/** What begins like one and is words to Markdown: its label, and the rest of its line. */
const ALMOST = /\[(?!\^)[^[\]\n]+\]:[ \t]*([^\n]*)/g;
/** An address of this computer or of an app on it, which holds the vault's name and paths. */
const LOCAL_ADDRESS = /(?<![a-z])(?!https?:)[a-z][a-z0-9+.-]*:\/\/[^\s)>\]|]*/gi;

const isPlace = (written: string): boolean => /^\S*\//.test(written) || namesFile(written.replace(/>?(?:\s+["'(].*)?$/, ''));

export const labelKey = (label: string): string => label.replace(/[\s>]+/g, ' ').trim().toLowerCase();

/** A text without the addresses set apart in it, and the labels its links name them by. */
export function withoutDefinitions(text: string): { readonly text: string; readonly labels: ReadonlySet<string> } {
  const labels = new Set<string>();
  const read = text.replace(DEFINITION, (_whole, marks: string, label: string) => {
    labels.add(labelKey(label));
    return marks;
  });
  return { text: read, labels };
}

/** A text whose tags and links are written, without the addresses that stand in it as words. */
export const withoutAddresses = (text: string): string => text.replace(ALMOST, (whole, rest: string) => (isPlace(rest) ? '' : whole)).replace(LOCAL_ADDRESS, '');

const NAME = '[a-z][a-z0-9:_.-]*';
const TAG = new RegExp(`<(/?)(${NAME})(?=[\\s/>])((?:"[^"]*"|'[^']*'|[^"'<>])*)>`, 'iy');
/** A tag whose quotes or whose end are missing: a browser takes for its own whatever stands there. */
const BROKEN_TAG = new RegExp(`<(/?)(${NAME})(?=[\\s/>])([^<>]*>|\\s[^<>]*?=[^<>]*?(?=\\n[ \\t>]*\\n|<|$))`, 'iy');
/** An address in angle brackets, a declaration, and what a browser reads as a comment. */
const ANGLES = /<(?:([^\s<>@:/]+@[^\s<>]+|(?:https?|mailto):[^\s<>]*)|[a-z][a-z0-9+.-]+:[^<>\n]*|[!?][^<>]*|\/[^<>]*)>/iy;

/** Elements whose content no page shows, or shows only where it cannot show the element. */
const UNSHOWN = /^(?:script|style|template|iframe|object|svg|math|title|head|textarea|select|datalist|audio|video|canvas|map|noscript|noembed|noframes|xmp)$/i;
const NO_CONTENT = /^(?:area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/i;
/** What stands on a line of its own on a page. */
const APART = /^(?:address|article|aside|blockquote|br|dd|details|div|dl|dt|figcaption|figure|footer|h[1-6]|header|hr|li|main|nav|ol|p|pre|section|summary|table|td|th|tr|ul)$/i;
/** A line in a quote, a list or a table, which a line break would take apart. */
const HELD_TOGETHER = /^[ \t]*(?:[>|#*+-]|\d+[.)])/;

const isHidden = (attributes: string): boolean => /(?:^|\s)hidden(?=[\s=/]|$)/i.test(attributes.replace(/"[^"]*"|'[^']*'/g, '""'))
  || /style\s*=[^]*?(?:display\s*:\s*none|visibility\s*:\s*(?:hidden|collapse)|(?:opacity|font-size)\s*:\s*0(?![.\d]*[1-9]))/i.test(attributes);

/** Where the element `name` ends whose content begins at `at` (`ends`: whether an end tag of its kind follows): past its end tag, else with its paragraph; a style or a script without one goes on to the end. */
function elementEnd(text: string, name: string, at: number, ends: boolean): number {
  const tags = new RegExp(`<(/?)${name}(?=[\\s/>])[^>]*>`, 'gi');
  tags.lastIndex = at;
  let depth = 1;
  for (let found = ends ? tags.exec(text) : null; found !== null; found = tags.exec(text)) {
    depth += found[1] === '/' ? -1 : 1;
    if (depth === 0) return tags.lastIndex;
  }
  if (/^(?:script|style)$/i.test(name)) return text.length;
  const blank = text.slice(at).search(/\n[ \t>]*\n/);
  return blank < 0 ? text.length : at + blank;
}

/** The marks a checkbox is drawn by on the page, the only tags a text is sent with: Atlas's own words, never the note's. */
const EMPTY_BOX = '<input type="checkbox">';
const TICKED_BOX = '<input type="checkbox" checked>';

/** What is written for a tag at `at`: a checkbox's mark, a break, or nothing. */
function tagWords(text: string, at: number, name: string, attributes: string): string {
  if (name.toLowerCase() === 'input') return /\btype\s*=\s*["']?\s*checkbox\b/i.test(attributes) ? /(?:^|\s)checked(?=[\s=/]|$)/i.test(attributes) ? TICKED_BOX : EMPTY_BOX : '';
  if (name.toLowerCase() === 'br' && !HELD_TOGETHER.test(text.slice(text.lastIndexOf('\n', at) + 1, at))) return '\n';
  return APART.test(name) ? ' ' : '';
}

/** A text with the words between its tags of HTML in place of them: no tag of its own is written out, and what a page would not show goes with its tag. The angle brackets around a link's address stay for the link to be read. */
export function withoutTags(text: string): string {
  /** Where the last end tag of each kind stands, looked for once. */
  const lastEnds = new Map<string, number>();
  const lastEnd = (name: string): number => {
    const kind = name.toLowerCase();
    const last = lastEnds.get(kind) ?? text.toLowerCase().lastIndexOf(`</${kind}`);
    lastEnds.set(kind, last);
    return last;
  };
  let read = '';
  let from = 0;
  for (let at = text.indexOf('<'); at >= 0; at = text.indexOf('<', Math.max(at + 1, from))) {
    const opening = /\]\([ \t]*(?:\n[ \t>]*)?$/.exec(text.slice(Math.max(0, at - 20), at));
    const address = opening === null ? null : addressAt(text, at - opening[0].length + 1);
    if (address !== null && address.address !== null) {
      read += text.slice(from, address.end);
      from = address.end;
      continue;
    }
    const pattern = [TAG, ANGLES, BROKEN_TAG].find((each) => {
      each.lastIndex = at;
      return each.test(text);
    });
    if (pattern === undefined) continue;
    const end = pattern.lastIndex;
    pattern.lastIndex = at;
    const found = pattern.exec(text);
    read += text.slice(from, at);
    from = end;
    if (pattern === ANGLES) {
      read += found?.[1] ?? '';
      continue;
    }
    const [, closing = '', name = '', attributes = ''] = found ?? [];
    const holds = closing === '' && !NO_CONTENT.test(name) && !attributes.endsWith('/') && (UNSHOWN.test(name) || isHidden(attributes));
    if (holds) from = elementEnd(text, name, end, lastEnd(name) >= end);
    else if (!(NO_CONTENT.test(name) && isHidden(attributes))) read += tagWords(text, at, name, attributes);
  }
  return read + text.slice(from);
}
