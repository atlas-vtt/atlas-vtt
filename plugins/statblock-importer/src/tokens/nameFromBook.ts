import type { CutPlace } from '../cutOut/cutChoice';
import type { FigureNames } from '../cutOut/names/figureNames';
import type { Rect } from '../geometry/rect';
import type { ScanBook } from '../scanJob/book/ScanBook';
import type { BookDraft } from '../scanJob/book/bookDraft';
import { statblockName } from '../scanJob/scanJobTypes';
import { freeTokenName } from '../scanJob/book/tokenName';

interface NamedToken {
  readonly id: string;
  /** The name it was given, and not by the user, which alone gives way to the book's. */
  readonly name: string;
  readonly page: number;
  readonly rect: Rect;
  /** Where it was clicked: another reading of a place may have another name. */
  readonly at?: CutPlace;
}

/** Gives a token just drawn the name its book prints, once that is read, unless the user named it meanwhile; the name it gave, `null` for none. */
export async function nameFromBook(names: FigureNames, book: Pick<ScanBook, 'edit'>, draft: () => BookDraft | null, token: NamedToken, counted: (name: string, count: number) => string): Promise<string | null> {
  const name = (await names.nameFor(token.page, token.rect))?.trim();
  const now = draft();
  const tokens = now?.tokens ?? [];
  if (!name || !now || !tokens.some(({ id, name: own, crop }) => id === token.id && own === token.name && crop.page === token.page)) return null;
  if (name === token.name) return name;
  const given = freeTokenName(tokens.filter(({ id }) => id !== token.id), name, (count) => counted(name, count));
  // The statblock it was drawn above is not always its own: the one of the name the book prints for it is.
  const statblock = now.statblocks.find((each) => statblockName(each)?.toLocaleLowerCase() === name.toLocaleLowerCase());
  if (given !== token.name) book.edit({ type: 'nameToken', id: token.id, from: token.name, name: given, ...(statblock ? { statblock: statblock.id } : {}), ...(token.at ? { at: token.at } : {}) });
  return given;
}
