import { addressAt, namesFile } from './addresses';
import { WEB_LINK } from './surroundings';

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
/** Any other address in angle brackets, a declaration, and what a browser reads as a comment. */
const ANGLES = /<(?:[a-z][a-z0-9+.-]+:[^<>\n]*|[!?][^<>]*|\/[^<>]*)>/iy;

/** What stands on a line of its own on a page. */
const APART = /^(?:address|article|aside|blockquote|br|dd|details|div|dl|dt|figcaption|figure|footer|h[1-6]|header|hr|li|main|nav|ol|p|pre|section|summary|table|td|th|tr|ul)$/i;
/** A line in a quote, a list or a table, which a line break would take apart. */
const HELD_TOGETHER = /^[ \t]*(?:[>|#*+-]|\d+[.)])/;

/** The marks a checkbox is drawn by on the page, the only tags a text is sent with: Atlas's own words, never the note's. */
const EMPTY_BOX = '<input type="checkbox">';
const TICKED_BOX = '<input type="checkbox" checked>';

/** What is written for a tag at `at`: a checkbox's mark, a break, or nothing. */
function tagWords(text: string, at: number, name: string, attributes: string): string {
  if (name.toLowerCase() === 'input') return /\btype\s*=\s*["']?\s*checkbox\b/i.test(attributes) ? /(?:^|\s)checked(?=[\s=/]|$)/i.test(attributes) ? TICKED_BOX : EMPTY_BOX : '';
  if (name.toLowerCase() === 'br' && !HELD_TOGETHER.test(text.slice(text.lastIndexOf('\n', at) + 1, at))) return '\n';
  return APART.test(name) ? ' ' : '';
}

/** Where the angle brackets end that begin at `at` around a link's address (`](<Party/My note.md>)`); null where none do. */
function linkAddressEnd(text: string, at: number): number | null {
  const opening = /\]\([ \t]*(?:\n[ \t>]*)?$/.exec(text.slice(Math.max(0, at - 20), at));
  const link = opening === null ? null : addressAt(text, at - opening[0].length + 1);
  return link === null || link.address === null ? null : text.indexOf('>', at) + 1;
}

/**
 * A text with the words between its tags of HTML in place of them: no tag of its own is written out.
 * What a page hides with a tag is gone before (`hiddenIn`). The angle brackets around a link's address
 * stay for the link to be read.
 */
export function withoutTags(text: string): string {
  let read = '';
  let from = 0;
  for (let at = text.indexOf('<'); at >= 0; at = text.indexOf('<', Math.max(at + 1, from))) {
    const address = linkAddressEnd(text, at);
    if (address !== null) {
      read += text.slice(from, address);
      from = address;
      continue;
    }
    for (const pattern of [WEB_LINK, TAG, ANGLES, BROKEN_TAG]) {
      pattern.lastIndex = at;
      const found = pattern.exec(text);
      if (found === null) continue;
      read += text.slice(from, at) + (pattern === WEB_LINK ? found[1] ?? '' : pattern === ANGLES ? '' : tagWords(text, at, found[2] ?? '', found[3] ?? ''));
      from = pattern.lastIndex;
      break;
    }
  }
  return read + text.slice(from);
}
