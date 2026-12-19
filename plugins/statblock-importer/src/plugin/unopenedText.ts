import { t } from '../i18n';
import type { Unopened } from '../book/BookSessions';
import { titleOf } from '../library/libraryModel';
import type { DraftPdf } from '../book/pdfRecord';
import type { BookEntry } from '../store/bookEntry';
import type { SetAsidePart } from '../store/bookStore';

/** What the user is told of a PDF that could not be opened. */
export function unopenedText(file: string, why: Unopened): string {
  switch (why.kind) {
    case 'password': return t('reader.unopened.password', { file });
    case 'not-pdf': return t('reader.unopened.not-pdf', { file });
    case 'too-large': return t('reader.unopened.too-large', { file });
    case 'no-pages': return t('reader.unopened.no-pages', { file });
    case 'damaged': return t('reader.unopened.damaged', { file, message: why.message });
  }
}

/** What the user is told of a PDF that could not be added as a book, and why in a few words. */
export function unaddedText(file: string, why: Unopened): string {
  return t(`library.unadded.${why.kind}`, { file });
}

/** What the user is told of a book's file of their work that could not be read as the book opened, and was set aside. */
export function setAsideText(part: SetAsidePart, pdf: DraftPdf): string {
  return t(`reader.setAside.${part}`, { title: titleOf(pdf.fileName, pdf.vaultPath) });
}

/** What the user is told of a book whose changes could not be written, however often they were tried. */
export function unwrittenText(entry: BookEntry | null): string {
  return entry ? t('reader.unwritten', { title: titleOf(entry.pdf.fileName, entry.pdf.vaultPath) }) : t('reader.unwrittenBook');
}
