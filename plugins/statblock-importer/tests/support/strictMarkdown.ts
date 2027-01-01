/**
 * What Markdown would draw, read by whoever takes the most for markup: Obsidian's own renderer, the plugins that act on
 * rendered text and those that run a note's plain text, all at once. It finds an element wherever one of them could, so a
 * text it finds none in is only text; what it takes for markup was held against Obsidian's renderer with random text.
 */

export interface StrictlyRead {
  /** What would be drawn as anything but text, by its kind. */
  readonly elements: readonly string[];
  /** The text as it reads. */
  readonly text: string;
}

/** Stands for a character a backslash made plain text. */
const PLAIN = '\u{f0000}';
const ENTITY = '&#64;';

const BLOCKS: readonly (readonly [string, RegExp])[] = [
  ['list', /^[ \t]*(?:[-*+]|\d{1,9}[.)])(?:\s|$)/],
  ['quote', /^[ \t]*>/],
  ['rule', /^[ \t]*(?:=+|-[-\s]*)$/],
  ['table', /^[|:\s-]*-[|:\s-]*$/],
];
const ANYWHERE: readonly (readonly [string, RegExp])[] = [
  ['heading', /^[ \t]*#{1,6}(?:\s|$)/],
  ['code', /`|~~~|^(?: {4}|\t)/],
  ['emphasis', /[*_]|~~|==/],
  ['math', /\$/],
  ['comment', /%%/],
  ['bracket', /\[|\]\(/],
  ['html', /<(?=\S)|&(?=#|[a-z\d]{2})/i],
  ['tag', /#(?:\D|\d*[^\d\s.,;:!?)])/],
  ['note', /\^/],
  ['address', /:\/\/|www\.(?=[^\s.])|\w@\w/i],
  ['reference', /@\w/],
  ['break', /\\$/],
];

export function strictMarkdown(markdown: string): StrictlyRead {
  const elements: string[] = [];
  // Looked for in the plain text, where a backslash says nothing.
  if (markdown.includes('<%')) elements.push('template');
  if (/\]\(|\[\[|<STATBLOCK-(?:WIKI|MARKDOWN)-LINK>/.test(markdown)) elements.push('link');
  const plain: string[] = [];
  const active = markdown.replaceAll(ENTITY, PLAIN).replace(/\\([!-/:-@[-`{-~])/g, PLAIN);
  markdown.replace(/\\([!-/:-@[-`{-~])|&#64;/g, (_, mark?: string) => {
    plain.push(mark ?? '@');
    return '';
  });
  const lines = active.split(/\r\n?|\n/);
  for (const line of lines) {
    // Atlas's sheet itself writes a line that stands alone so that it opens no block.
    for (const [kind, found] of lines.length > 1 ? [...BLOCKS, ...ANYWHERE] : ANYWHERE) if (found.test(line)) elements.push(kind);
  }
  let at = 0;
  const drawn = active.replaceAll(PLAIN, () => plain[at++] ?? '');
  // Looked for in what is drawn, where no backslash is left.
  if (drawn.includes('::')) elements.push('field');
  return { elements, text: drawn.replace(/\u2060/g, '') };
}

/** A key a template names, which no renderer sees. */
const KEY = /^[\p{L}\p{N}_]+$/u;

/** Every text in a value, at any depth, the names in a list of numbers too. */
export function textsIn(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(textsIn);
  return value !== null && typeof value === 'object' ? Object.entries(value).flatMap(([key, item]) => [...(KEY.test(key) ? [] : [key]), ...textsIn(item)]) : [];
}
