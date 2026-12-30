import type { Rect } from '../geometry/rect';
import type { ScanBook } from '../scanJob/book/ScanBook';
import type { BookDraft } from '../scanJob/book/bookDraft';
import { freeTokenName } from '../scanJob/book/tokenName';

/** Reads the name a book prints for the figure in a square. */
export interface FigureNamer {
  /** `null` where the page does not say for sure. */
  readonly nameFor: (page: number, rect: Rect) => Promise<string | null>;
}

interface NamedToken {
  readonly id: string;
  /** The name it was given as it was drawn, which alone gives way to the book's. */
  readonly name: string;
  readonly page: number;
  readonly rect: Rect;
}

/** Gives a token just drawn the name its book prints, once that is read, unless the user named it meanwhile; whether it did. */
export async function nameFromBook(names: FigureNamer, book: Pick<ScanBook, 'edit'>, draft: () => BookDraft | null, token: NamedToken, counted: (name: string, count: number) => string): Promise<boolean> {
  const name = (await names.nameFor(token.page, token.rect))?.trim();
  const tokens = draft()?.tokens ?? [];
  // A token removed gives its id to the next one drawn: it is known by its square's page too.
  if (!name || !tokens.some(({ id, name: now, crop }) => id === token.id && now === token.name && crop.page === token.page)) return false;
  book.edit({ type: 'nameToken', id: token.id, from: token.name, name: freeTokenName(tokens, name, (count) => counted(name, count)) });
  return true;
}
