import { t } from '../../i18n';
import type { LibraryBook } from '../../library/libraryModel';

/** The one quiet line under a book's title: its statblocks, how many have art and whether it is imported, or how far its reading is. */
export function bookLine(book: Pick<LibraryBook, 'stage'>): string {
  const { stage } = book;
  if (stage.kind === 'unread') return t('library.unread');
  if (stage.kind === 'reading') return t('library.reading', { percent: Math.round(stage.share * 100) });
  if (stage.kind === 'stopped') return [t('library.stopped', { percent: Math.round(stage.share * 100) }), t('library.read', { count: stage.found })].join(' · ');
  if (stage.kind === 'read') return stage.found > 0 ? t('library.read', { count: stage.found }) : t('library.nothingFound');
  return [t('library.statblocks', { count: stage.statblocks }), t('library.withArt', { count: stage.withArt }), t(`library.save.${stage.save}`)].join(' · ');
}
