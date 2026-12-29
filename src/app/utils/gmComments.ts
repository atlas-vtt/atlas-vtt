/**
 * The comments a GM writes for themselves (`%% … %%`, `<!-- … -->`), found in a text players get.
 * Whether Obsidian reads a mark as a comment's depends on all that stands around it (code, links, addresses,
 * blocks), and one it reads as plain text turns every comment after it inside out. So nothing of that is read
 * here: words stay after a comment only in a text that holds nothing but words, numbers and punctuation, with
 * each comment whole on its line. Any other text ends at its first mark.
 */

const MARK = /%%|<!--/;
/** All such a text may hold. */
const PLAIN = /^[\p{L}\p{N}\p{M}\s.,;:!?'"“”‘’„«»()*_+\-–—−=/%&°•…→@#{}]*$/u;
/** An address, in which a mark is part of the address. */
const ADDRESS = /:\/\/|www\.|mailto:|xmpp:/i;
/** A word or number right before a mark, which may be its own (`50%%`). */
const WORD_BEFORE = /[\p{L}\p{N}]$/u;

/** What of a text is the GM's: its comments, or, where one of its marks may be none, everything from the first on. */
export interface GmComments {
  readonly comments: readonly (readonly [from: number, to: number])[];
  /** Infinity where every comment is clear. */
  readonly unclearFrom: number;
}

const NONE: GmComments = { comments: [], unclearFrom: Infinity };

/** Where the comments of a line stand in it, their marks included; null where its marks are no pairs, or one may belong to a word. */
function commentsInLine(line: string): [from: number, to: number][] | null {
  const comments: [number, number][] = [];
  for (let from = line.indexOf('%%'); from >= 0; from = line.indexOf('%%', from)) {
    const end = line.indexOf('%%', from + 2);
    if (end < 0 || WORD_BEFORE.test(line.slice(comments.at(-1)?.[1] ?? 0, from))) return null;
    comments.push([from, end + 2]);
    from = end + 2;
  }
  return comments;
}

/** The comments of `text`, whose line breaks are `\n`. */
export function gmCommentsIn(text: string): GmComments {
  const unclearFrom = text.search(MARK);
  if (unclearFrom < 0) return NONE;
  const unclear: GmComments = { comments: [], unclearFrom };
  if (!PLAIN.test(text) || ADDRESS.test(text) || text.includes('%%%')) return unclear;
  const comments: (readonly [number, number])[] = [];
  let start = 0;
  for (const line of text.split('\n')) {
    const found = commentsInLine(line);
    if (found === null) return unclear;
    comments.push(...found.map(([from, to]) => [start + from, start + to] as const));
    start += line.length + 1;
  }
  return { comments, unclearFrom: Infinity };
}

const withLineFeeds = (text: string): string => text.replace(/\r\n?/g, '\n');

/** Whether every comment of `text` ends in it for certain, so that none reaches into what follows. */
export const endsItsComments = (text: string): boolean => gmCommentsIn(withLineFeeds(text)).unclearFrom === Infinity;

/** `text` without the GM's comments, the very text where it holds none. */
export function withoutGmComments(text: string): string {
  if (!MARK.test(text)) return text;
  const read = withLineFeeds(text);
  const { comments, unclearFrom } = gmCommentsIn(read);
  let shown = '';
  let from = 0;
  for (const [start, end] of comments) {
    shown += read.slice(from, start);
    from = end;
  }
  shown += read.slice(from, unclearFrom);
  return shown.split('\n').map((line) => line.trimEnd()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
