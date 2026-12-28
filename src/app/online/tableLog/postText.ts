/** A post longer than this, in characters or lines, shows its first lines until it is opened. */
const FOLDED_CHARACTERS = 420;
const FOLDED_LINES = 8;

export const isLongPost = (body: string): boolean => body.length > FOLDED_CHARACTERS || body.split('\n').length > FOLDED_LINES;

const LIST_MARK = /^(\s*)[-*+]\s+(?:\[[ xX]\]\s+)?/;

/** A post's Markdown as plain lines: marks of headings, emphasis and code left out, a list's dash as a bullet that keeps its indent. */
export function plainPost(markdown: string): string {
  return markdown.split('\n').map((line) => line
    .replace(/^\s{0,3}#{1,6}\s+/, '')
    .replace(LIST_MARK, '$1• ')
    .replace(/<\/?[a-z][^<>\n]*>/gi, '')
    .replace(/\*\*|__|~~|`+/g, '')
    .replace(/(^|[^\p{L}\p{N}*])\*(?!\s)([^*\n]+?)\*(?![\p{L}\p{N}])/gu, '$1$2')).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
