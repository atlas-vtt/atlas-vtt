import { matchedParts } from './sideSearch';

/**
 * A highlight's note as the side list shows it, pure: its words without the marks of its Markdown, and where it starts
 * so that what a search found in it is in view.
 */

/** Each Markdown mark a note may hold, and what of it is read. Single `_` stays: it joins names more often than it stresses. */
const MARKS: readonly (readonly [RegExp, string])[] = [
  [/!?\[\[[^\]|]*\|([^\]]*)\]\]/gu, '$1'],
  [/!?\[\[([^\]]*)\]\]/gu, '$1'],
  [/!?\[([^\]]*)\]\([^)]*\)/gu, '$1'],
  [/^[ \t]{0,3}#{1,6}[ \t]+/gmu, ''],
  [/^[ \t]{0,3}>[ \t]?/gmu, ''],
  [/^([ \t]*)[-*+][ \t]+\[[ xX]\][ \t]+/gmu, '$1'],
  [/^([ \t]*)[-*+][ \t]+/gmu, '$1• '],
  [/(\*\*|__|~~|==)(?=\S)(.+?)(?<=\S)\1/gu, '$2'],
  [/\*(?=\S)(.+?)(?<=\S)\*/gu, '$1'],
  [/`([^`]*)`/gu, '$1'],
];

/** The note's words and lines, without its Markdown's marks or blank lines. */
export function notePlain(note: string): string {
  const plain = MARKS.reduce((text, [mark, read]) => text.replace(mark, read), note);
  return plain.replace(/\n[ \t]*(?=\n)/gu, '').replace(/\n{2,}/gu, '\n').trim();
}

/** About what the side list's three lines of a note hold: a match within them, on its first lines, is in view. */
const IN_VIEW = 100;
const IN_VIEW_LINES = 3;
/** About the words kept before a match further on, so that it reads in its sentence. */
const LEAD = 24;

/** Where in `text` the first piece a search's `words` find begins; `null` where they find none. */
function firstMatch(text: string, words: readonly string[]): number | null {
  let at = 0;
  for (const part of matchedParts(text, words)) {
    if (part.matched) return at;
    at += part.text.length;
  }
  return null;
}

/**
 * Where `text` shown under its highlight starts: at its beginning, unless what `words` find first lies past its first
 * lines; then at the line it is on, or a few words before it where that line begins long before.
 */
export function noteStart(text: string, words: readonly string[]): number {
  const found = firstMatch(text, words);
  if (found === null) return 0;
  const before = text.slice(0, found);
  if (found <= IN_VIEW && before.split('\n').length <= IN_VIEW_LINES) return 0;
  const line = before.lastIndexOf('\n') + 1;
  if (found - line <= LEAD) return line;
  const space = text.indexOf(' ', found - LEAD);
  return space >= 0 && space < found ? space + 1 : found;
}
