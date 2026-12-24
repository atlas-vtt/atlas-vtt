import type { App } from 'obsidian';
import { bookPageOfSubpath, bookPageSubpath, type BookPageLink } from '../types/pinLinkTypes';
import { bookProvider } from './bookProvider';
import type { BookAsset } from './bookTypes';

/**
 * Links to a book's page as the book reader copies and drags them: a Markdown link to the book's PDF with the page
 * after `#` (`[[Books/Guide.pdf#page=12|Guide, p. 12]]`, `[Guide, p. 12](Books/Guide.pdf#page=12)`), read into the page
 * of a library book a pin links, and the reader opened at that page.
 */

const WIKILINK = /\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/;
const MARKDOWN_LINK = /\[[^\]]*\]\(\s*(<[^>]+>|[^)\s]+)\s*\)/;

function decoded(target: string): string {
  const bare = target.startsWith('<') && target.endsWith('>') ? target.slice(1, -1) : target;
  try {
    return decodeURI(bare);
  } catch {
    return bare;
  }
}

/** The link's target (`path#subpath`) of the first link in `text`, or the whole text where it holds no link. */
function linkTarget(text: string): string {
  const trimmed = text.trim();
  const wiki = WIKILINK.exec(trimmed);
  if (wiki?.[1]) return wiki[1].trim();
  const markdown = MARKDOWN_LINK.exec(trimmed);
  return markdown?.[1] ? decoded(markdown[1]) : trimmed;
}

/**
 * The page of a library book a link in `text` names; null where it names none. The PDF is found as Obsidian resolves
 * the link from `sourcePath`, else, for a book whose PDF is missing, by the path the library last knew it at.
 */
export function bookPageLinkInText(app: App, books: readonly BookAsset[], text: string, sourcePath: string): BookPageLink | null {
  const target = linkTarget(text);
  const hash = target.indexOf('#');
  if (hash <= 0) return null;
  const path = target.slice(0, hash).trim();
  if (!path.toLowerCase().endsWith('.pdf')) return null;
  const file = app.metadataCache.getFirstLinkpathDest(path, sourcePath);
  const pdfPath = file?.path ?? path;
  const book = books.find((each) => each.pdfPath === pdfPath);
  return book ? bookPageOfSubpath(book.id, target.slice(hash + 1)) : null;
}

/** Opens the book's reader at the page; false where no provider opens books at a place. */
export function openBookPage(link: BookPageLink): boolean {
  const provider = bookProvider.get();
  if (!provider?.openAt) return false;
  provider.openAt(link.book, bookPageSubpath(link));
  return true;
}
