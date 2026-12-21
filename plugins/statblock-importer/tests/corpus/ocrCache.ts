import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { OCR_TEXT_VERSION, type OcrText, type OcrTextPage } from '../../src/textReader/ocr/ocrText';
import { corpusDir } from './corpusBooks';

/**
 * Our recogniser's reading of the corpus's scanned books, one file per page under
 * `text-lab/unknown/ocr/<hash start>/` in the corpus folder (it holds the book's text, so it is never
 * committed). `ocrBooks.corpus.test.ts` writes it; the suites read it as the plugin reads its kept
 * recognition of a Book.
 */

export const OCR_CACHE = path.join(corpusDir(), 'text-lab', 'unknown', 'ocr');

function bookFolder(sha256: string): string {
  return path.join(OCR_CACHE, sha256.slice(0, 8));
}

function pageFile(sha256: string, page: number): string {
  return path.join(bookFolder(sha256), `p${String(page).padStart(4, '0')}.json`);
}

/** The page as kept, of whatever version; null where none is. */
export function keptOcrPage(sha256: string, page: number): { readonly version: number; readonly page: OcrTextPage } | null {
  const file = pageFile(sha256, page);
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) as { version: number; page: OcrTextPage } : null;
}

export function writeOcrPage(sha256: string, page: OcrTextPage): void {
  mkdirSync(bookFolder(sha256), { recursive: true });
  writeFileSync(pageFile(sha256, page.page), JSON.stringify({ version: OCR_TEXT_VERSION, page }));
}

/** The kept pages of the book, or null where none of this version is kept. */
export function readOcrText(sha256: string): OcrText | null {
  const folder = bookFolder(sha256);
  if (!existsSync(folder)) return null;
  const pages = readdirSync(folder).filter((file) => file.endsWith('.json')).flatMap((file): OcrTextPage[] => {
    const kept = JSON.parse(readFileSync(path.join(folder, file), 'utf8')) as { version: number; page: OcrTextPage };
    return kept.version === OCR_TEXT_VERSION ? [kept.page] : [];
  });
  return pages.length ? { version: OCR_TEXT_VERSION, pages } : null;
}
