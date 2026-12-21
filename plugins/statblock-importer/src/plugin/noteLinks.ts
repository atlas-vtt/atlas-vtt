/** Links in a note's Markdown source, as a click in live preview lands on them. Pure. */

const WIKILINK = /!?\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g;
const MARKDOWN_LINK = /!?\[[^\]]*\]\(\s*(<[^>]*>|[^)\s]+)(?:\s+"[^"]*")?\s*\)/g;

function decoded(target: string): string {
  const bare = target.startsWith('<') && target.endsWith('>') ? target.slice(1, -1) : target;
  try {
    return decodeURI(bare);
  } catch {
    return bare;
  }
}

/** The link text of the wikilink or Markdown link of `text` that `column` lies in; `null` where it lies in none. */
export function linkTextAt(text: string, column: number): string | null {
  for (const pattern of [WIKILINK, MARKDOWN_LINK]) {
    for (const match of text.matchAll(pattern)) {
      const start = match.index;
      const target = match[1];
      if (target !== undefined && column >= start && column <= start + match[0].length) return pattern === WIKILINK ? target.trim() : decoded(target);
    }
  }
  return null;
}

/** A link text's path and its subpath, without the `#`. */
export function splitLinkText(linkText: string): { readonly path: string; readonly subpath: string } {
  const at = linkText.indexOf('#');
  return at < 0 ? { path: linkText, subpath: '' } : { path: linkText.slice(0, at), subpath: linkText.slice(at + 1) };
}
