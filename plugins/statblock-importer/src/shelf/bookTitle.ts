/**
 * The name a list of results gives a book: the name Atlas's library shows, unless that is only its file's name
 * (`thornwake-bestiary-2024`) and the PDF names itself better in its own metadata.
 */

/** Titles that word processors and layout programs leave in a PDF in place of one. */
const NO_TITLE = /^(?:untitled|document|title|microsoft word\b|adobe\b)|\.(?:pdf|docx?|indd|qxd|rtf|txt)$/iu;
const LONGEST = 120;

/** Whether `name` is a file's name rather than a title: one word joined by hyphens, underscores or dots. */
export function isFileName(name: string): boolean {
  const trimmed = name.trim();
  return trimmed !== '' && !/\s/u.test(trimmed) && /[\p{L}\d][-_.][\p{L}\d]/u.test(trimmed);
}

/** `name`, or the PDF's own `pdfTitle` where `name` is only a file's name and the PDF's is a title. */
export function bookTitle(name: string, pdfTitle: string | null): string {
  if (!isFileName(name) || pdfTitle === null) return name;
  const title = pdfTitle.replace(/\s+/gu, ' ').trim();
  const usable = title.length >= 3 && title.length <= LONGEST && /\p{L}/u.test(title) && !NO_TITLE.test(title) && !isFileName(title);
  return usable ? title : name;
}
