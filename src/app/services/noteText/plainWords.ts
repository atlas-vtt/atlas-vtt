/** Links, footnote marks and code that are whole on their line, with nothing in them that may begin something else. */
const WHOLE = /!?\[\[[^[\]<>`\\$%]+\]\]|!?\[[^[\]<>`\\$|%]*\]\([^()\s<>`\\$|%]*\)|\[\^[^[\]\s^<>`\\$|%]+\](?!:)|`[^`]+`/g;
/** An address of the web with the blank after it: without one it may go on into what follows. */
const ADDRESS = /(?:[a-z][a-z0-9+.-]*:\/\/|www\.)[^\s<>[\]`\\$|]*(?=\s)/gi;
const ANY_ADDRESS = /:\/\/|www\./i;
/** Words, numbers, signs and blanks: nothing that begins code, a link, a formula, a cell, an element or an escape. */
const WORDS = /^(?:[^[\]\\`$|<\p{Cc}]|\t|<(?![a-z!?/]))*$/iu;

/** Whether a part of a line is plain words, with links and code only where they are whole within it. `isLast`: nothing follows it on its line. */
export function isPlainWords(part: string, isLast: boolean): boolean {
  const rest = `${part}${isLast ? '\n' : ''}`.replace(WHOLE, ' ').replace(ADDRESS, ' ').trimEnd();
  return WORDS.test(rest) && !ANY_ADDRESS.test(rest);
}
