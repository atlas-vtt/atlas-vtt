import type { FigureNames } from '../cutOut/names/figureNames';
import type { Rect } from '../geometry/rect';
import type { ScanBook } from '../scanJob/book/ScanBook';
import type { BookDraft } from '../scanJob/book/bookDraft';
import { freeTokenName } from '../scanJob/book/tokenName';

interface NamedToken {
  readonly id: string;
  /** The name it was given, and not by the user, which alone gives way to the book's. */
  readonly name: string;
  readonly page: number;
  readonly rect: Rect;
}

/** Gives a token just drawn the name its book prints, once that is read, unless the user named it meanwhile; the name it gave, `null` for none. */
export async function nameFromBook(names: FigureNames, book: Pick<ScanBook, 'edit'>, draft: () => BookDraft | null, token: NamedToken, counted: (name: string, count: number) => string): Promise<string | null> {
  const name = (await names.nameFor(token.page, token.rect))?.trim();
  const tokens = draft()?.tokens ?? [];
  // A token removed gives its id to the next one drawn: it is known by its square's page too.
  if (!name || !tokens.some(({ id, name: now, crop }) => id === token.id && now === token.name && crop.page === token.page)) return null;
  const given = freeTokenName(tokens.filter(({ id }) => id !== token.id), name, (count) => counted(name, count));
  if (given !== token.name) book.edit({ type: 'nameToken', id: token.id, from: token.name, name: given });
  return given;
}
