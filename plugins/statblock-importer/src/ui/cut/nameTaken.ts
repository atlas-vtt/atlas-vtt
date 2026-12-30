import { t } from '../../i18n';
import type { BookSession } from '../../book/BookSession';
import type { BookWork } from '../../book/bookWork';
import { nameFromBook } from '../../tokens/nameFromBook';
import type { Crop } from '../../scanJob/book/bookDraft';
import type { CutStage } from './cutStage';

/** Gives token `id`, now called `name` and not by the user, the name its book prints for what is in `crop`. */
export async function nameTaken(session: Pick<BookSession, 'figureNames'>, work: Pick<BookWork, 'book' | 'store'>, stage: CutStage, { id, name, crop }: { readonly id: string; readonly name: string; readonly crop: Crop }): Promise<void> {
  try {
    const given = await nameFromBook(session.figureNames, work.book, () => work.store.getState().draft, { id, name, page: crop.page, rect: crop.rect }, (each, count) => t('book.token.counted', { name: each, count }));
    if (given === null) return;
    stage.setState(({ taken }) => ({ named: id, ...(taken?.id === id ? { taken: { ...taken, name: given } } : {}) }));
  } catch (error) {
    console.error('[Atlas Books] The name of a figure could not be read', error);
  }
}
