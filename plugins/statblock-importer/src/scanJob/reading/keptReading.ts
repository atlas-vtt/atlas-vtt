import { isPlainRecord } from '../../atlasModel/statblocks/values/fieldValueOf';
import { pdfOf, type DraftPdf } from '../../book/pdfRecord';
import { listOf, rectOf } from '../../store/fileParse';
import { fieldsOf } from '../book/draftParse';
import { parseDoubts, storedStatblocks } from '../doubtKind';
import { bookSchemaOf, type BookSchema } from '../../ownSchema/bookSchemaRecord';
import type { Rect } from '../../geometry/rect';
import { placesOf } from '../fieldRegions';
import { FIVE_E_TEMPLATE_ID } from '../fiveEValues';
import type { ReadStatblock } from '../scanJobTypes';
import { checkpointOf } from './checkpointParse';
import { sameStamp, stampOf } from './readerStamp';
import type { ReaderStamp, ReadingCheckpoint } from './statblockReader';

/**
 * A book's reading as it is kept on disk, so a book is read once: the statblocks the reader found,
 * the pages it could not read, which reader made it and the template its statblocks are keyed for,
 * and, while it is unfinished, what the reader needs to go on from where it stopped. Kept apart from
 * the draft, which is written on every edit while the reading stays as it was read. Building and
 * parsing are pure.
 */

export type ReadingProgress =
  | { readonly kind: 'complete' }
  /** Stopped, or cut off by closing Obsidian: the reading goes on from `checkpoint`. */
  | { readonly kind: 'partial'; readonly checkpoint: ReadingCheckpoint };

export interface KeptReading {
  readonly version: 1;
  readonly pdf: DraftPdf;
  readonly reader: ReaderStamp;
  /** The template its statblocks are keyed for where they name none of their own. */
  readonly template: string | null;
  readonly statblocks: readonly ReadStatblock[];
  /** The templates the reading made of the Book itself; absent where it read into the vault's. */
  readonly schema?: BookSchema;
  /** Zero-based pages that could not be read. */
  readonly skippedPages: readonly number[];
  readonly progress: ReadingProgress;
}

/** Whether a partial reading can go on as one stamped `stamp`: one of another reader or version would mix two readers' pages. */
export function resumableWith(reading: KeptReading, stamp: ReaderStamp): ReadingCheckpoint | null {
  const { progress } = reading;
  return progress.kind === 'partial' && sameStamp(reading.reader, stamp) ? progress.checkpoint : null;
}

/**
 * Whether a kept reading still stands for its book, whose readings may now carry `stamps`. One that
 * found nothing and is stamped otherwise does not: the book is read again by itself. Statblocks
 * found stay, whoever found them: they may have been worked on.
 */
export function standsWith(reading: KeptReading, stamps: readonly ReaderStamp[]): boolean {
  return reading.statblocks.length > 0 || reading.progress.kind === 'partial' || stamps.some((stamp) => sameStamp(reading.reader, stamp));
}

/** How far a kept reading came, 0 to 1. */
export function readShare(reading: KeptReading): number {
  const { progress } = reading;
  return progress.kind === 'complete' ? 1 : Math.min(1, progress.checkpoint.nextPage / Math.max(1, reading.pdf.pageCount));
}

const isString = (value: unknown): value is string => typeof value === 'string';
const isPage = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0;

function partOf(value: unknown): { readonly page: number; readonly rect: Rect } | null {
  const rect = isPlainRecord(value) ? rectOf(value.rect) : null;
  return rect && isPlainRecord(value) && isPage(value.page) ? { page: value.page, rect } : null;
}

function statblockOf(value: unknown): ReadStatblock | null {
  if (!isPlainRecord(value) || !isString(value.id) || !isPage(value.page)) return null;
  const rect = rectOf(value.rect);
  const continuation = value.continuation === undefined ? undefined : rectOf(value.continuation);
  const fields = fieldsOf(value.fields);
  const doubts = parseDoubts(value.flags);
  if (!rect || continuation === null || !fields || !doubts || !(value.templateId === undefined || isString(value.templateId))) return null;
  const further = value.furtherParts === undefined ? undefined : listOf(value.furtherParts, partOf);
  if (further === null) return null;
  return { id: value.id, page: value.page, rect, ...(continuation ? { continuation } : {}), ...(further?.length ? { furtherParts: further } : {}), fields, doubts, ...(isString(value.templateId) ? { templateId: value.templateId } : {}), ...placesOf(value) };
}

/**
 * A reading kept before its template was named takes the template its reader wrote for then: the
 * scan reader's, which the text reader of then named as its own too. Its statblocks cannot say
 * otherwise: those of the Book's kind name no template, only those of other kinds do.
 */
function templateOf(value: unknown): string | null {
  return isString(value) || value === null ? value : FIVE_E_TEMPLATE_ID;
}

function progressOf(value: unknown, pageCount: number): ReadingProgress | null {
  if (!isPlainRecord(value)) return null;
  if (value.kind === 'complete') return { kind: 'complete' };
  const checkpoint = value.kind === 'partial' ? checkpointOf(value.checkpoint) : null;
  return checkpoint && checkpoint.nextPage <= pageCount ? { kind: 'partial', checkpoint } : null;
}

/** The reading as its file keeps it. */
export function keptReadingFile(reading: KeptReading): unknown {
  return { ...reading, statblocks: storedStatblocks(reading.statblocks) };
}

/** A kept reading read back as untrusted data; `null` for a file of another version, another PDF or another shape. */
export function parseKeptReading(text: string, sha256: string): KeptReading | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isPlainRecord(raw) || raw.version !== 1 || !isPlainRecord(raw.pdf)) return null;
  const pdf = pdfOf(raw.pdf, sha256);
  const statblocks = listOf(raw.statblocks, statblockOf);
  const skippedPages = Array.isArray(raw.skippedPages) && raw.skippedPages.every(isPage) ? raw.skippedPages : null;
  const progress = pdf ? progressOf(raw.progress, pdf.pageCount) : null;
  const reader = progress ? stampOf(raw.reader, progress.kind === 'partial') : null;
  if (!pdf || !reader || !statblocks || !skippedPages || !progress) return null;
  const schema = bookSchemaOf(raw.schema);
  return { version: 1, pdf, reader, template: templateOf(raw.template), statblocks, ...(schema ? { schema } : {}), skippedPages, progress };
}
