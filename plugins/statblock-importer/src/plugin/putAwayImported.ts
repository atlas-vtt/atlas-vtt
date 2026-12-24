import { workOf } from '../book/bookWork';
import type { OverlayImporter } from './BookOverlay';

/**
 * What an import made stays shown until no view shows the book any more; a book shown again then shows the book. An
 * import that ended while no view showed the book (its view went meanwhile) is shown by the next view that does. The
 * book's work and its reader record are written as its last view goes.
 */
export function putAwayImported(importer: Pick<OverlayImporter, 'sessions' | 'library'>, sha256: string): void {
  const job = importer.sessions.forBook(sha256);
  const work = job && workOf(job);
  if (work?.store.getState().step === 'saved') work.book.reopen();
  const { library } = importer;
  void Promise.all([work?.book.flush(), job?.reader.save()]).then(() => (typeof library.flush === 'function' ? library.flush() : undefined));
}
