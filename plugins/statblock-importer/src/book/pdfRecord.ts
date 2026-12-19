import { isPlainRecord } from '../atlasModel/statblocks/values/fieldValueOf';
import type { PdfDocInfo } from '../source/pdfTypes';
import { isNumber, isString } from '../store/fileParse';
import type { BookSource } from './bookSource';

/** The PDF a book's files are of, as it was last opened: kept in its draft, its reading and its reader record. */
export interface DraftPdf {
  readonly sha256: string;
  readonly fileName: string;
  readonly pageCount: number;
  /** Where it was last seen in the vault; `null` for a PDF only ever opened from outside the vault. */
  readonly vaultPath: string | null;
  /** Its size in bytes: only a file of this size can be the same PDF. */
  readonly byteLength: number | null;
  /** The first page's size in page points: the cover's shape, known before the cover is drawn. */
  readonly firstPage: { readonly width: number; readonly height: number } | null;
}

/** The PDF as a draft knows it, as it was opened now. */
export function draftPdfOf(info: PdfDocInfo, fileName: string, source: BookSource): DraftPdf {
  const first = info.pages[0];
  return {
    sha256: info.sha256,
    fileName,
    pageCount: info.pageCount,
    vaultPath: source.kind === 'vault' ? source.path : null,
    byteLength: info.byteLength > 0 ? info.byteLength : null,
    firstPage: first && first.width > 0 && first.height > 0 ? { width: first.width, height: first.height } : null,
  };
}

function samePage(a: DraftPdf['firstPage'], b: DraftPdf['firstPage']): boolean {
  return a === b || (a !== null && b !== null && a.width === b.width && a.height === b.height);
}

/** The PDF as just opened, over what the draft knew of it: a vault path stays known while the PDF comes from outside the vault. */
export function seenPdf(known: DraftPdf, seen: DraftPdf): DraftPdf {
  const next: DraftPdf = { ...seen, vaultPath: seen.vaultPath ?? known.vaultPath, byteLength: seen.byteLength ?? known.byteLength, firstPage: seen.firstPage ?? known.firstPage };
  const same = next.fileName === known.fileName && next.pageCount === known.pageCount && next.vaultPath === known.vaultPath && next.byteLength === known.byteLength && samePage(next.firstPage, known.firstPage);
  return same ? known : next;
}

/** A page's size in points; `null` for anything else. */
function pageSizeOf(value: unknown): DraftPdf['firstPage'] {
  return isPlainRecord(value) && isNumber(value.width) && isNumber(value.height) && value.width > 0 && value.height > 0 ? { width: value.width, height: value.height } : null;
}

/** The PDF's part. Drafts written before the library knew where a PDF lies hold its hash, name and page count alone. */
export function pdfOf(value: Record<string, unknown>, sha256: string): DraftPdf | null {
  if (value.sha256 !== sha256 || !isString(value.fileName) || !isNumber(value.pageCount)) return null;
  const vaultPath = isString(value.vaultPath) && value.vaultPath !== '' ? value.vaultPath : null;
  const byteLength = isNumber(value.byteLength) && value.byteLength > 0 ? value.byteLength : null;
  return { sha256, fileName: value.fileName, pageCount: value.pageCount, vaultPath, byteLength, firstPage: pageSizeOf(value.firstPage) };
}
