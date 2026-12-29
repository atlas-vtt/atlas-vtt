import { isPlainRecord } from '../atlasModel/statblocks/values/fieldValueOf';
import { listOf, rectOf } from '../store/fileParse';
import type { OutlineEntry, PageSize, PdfDocInfo, TextCoverage, TextLayerKind } from '../source/pdfTypes';

/** A PDF's summary read back from a file as untrusted data: every part is checked, and anything else is no summary. Pure. */

const KINDS: readonly TextLayerKind[] = ['all', 'some', 'none'];
const MAX_OUTLINE_DEPTH = 8;

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const isIndex = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0;
const indicesOf = (value: unknown): number[] | null => listOf(value, (item) => (isIndex(item) ? item : null));

function pageSizeOf(value: unknown): PageSize | null {
  if (!isPlainRecord(value) || !isNumber(value.width) || !isNumber(value.height)) return null;
  const mediaBox = rectOf(value.mediaBox);
  return mediaBox ? { width: value.width, height: value.height, mediaBox } : null;
}

function outlineEntryOf(value: unknown, depth: number): OutlineEntry | null {
  if (depth > MAX_OUTLINE_DEPTH || !isPlainRecord(value) || typeof value.title !== 'string') return null;
  const page = value.page === null ? null : isIndex(value.page) ? value.page : undefined;
  const top = value.top === null ? null : isNumber(value.top) ? value.top : undefined;
  const children = listOf(value.children, (child) => outlineEntryOf(child, depth + 1));
  return page === undefined || top === undefined || !children ? null : { title: value.title, page, top, children };
}

function coverageOf(value: unknown): TextCoverage | null {
  if (!isPlainRecord(value)) return null;
  const sampled = indicesOf(value.sampled);
  const withText = indicesOf(value.withText);
  const scanned = value.scanned === undefined ? undefined : indicesOf(value.scanned);
  const unlettered = value.unlettered === undefined ? undefined : indicesOf(value.unlettered);
  const kind = KINDS.find((each) => each === value.kind);
  if (!sampled || !withText || !kind || scanned === null || unlettered === null) return null;
  // Without a page of text it may be a book of letterless fonts, which older summaries did not tell: it is looked at anew.
  if (kind === 'none' && !unlettered) return { sampled: [], withText, kind };
  return { sampled, withText, kind, ...(scanned ? { scanned } : {}), ...(unlettered ? { unlettered } : {}) };
}

export function parseDocInfo(value: unknown, sha256: string): PdfDocInfo | null {
  if (!isPlainRecord(value) || value.sha256 !== sha256 || !isIndex(value.byteLength) || !isIndex(value.pageCount) || typeof value.mayExtract !== 'boolean') return null;
  const pages = listOf(value.pages, pageSizeOf);
  const outline = listOf(value.outline, (entry) => outlineEntryOf(entry, 0));
  const textCoverage = coverageOf(value.textCoverage);
  const encryption = value.encryption === null || typeof value.encryption === 'string' ? value.encryption : undefined;
  const title = value.title === null || typeof value.title === 'string' ? value.title : undefined;
  if (!pages || pages.length !== value.pageCount || !outline || !textCoverage || encryption === undefined || title === undefined) return null;
  return { sha256, byteLength: value.byteLength, pageCount: value.pageCount, pages, outline, encryption, mayExtract: value.mayExtract, textCoverage, title };
}
