import { OCR_TEXT_VERSION, type OcrText, type OcrTextJson, type OcrTextLine, type OcrTextPage, type OcrTextWord } from '../textReader/ocr/ocrText';
import { readWhole, removeWhole, writeWhole, type Disk } from './bookFiles';
import { isNumber, isString, listOf, rectOf } from './fileParse';

/**
 * What our recogniser read of a scanned book's pages, `recognition/<sha256>.json`: the book's `OcrText` as JSON, kept
 * while the pages are recognised and whole once they are, so the minutes of recognition are spent once. A file of
 * another version, or one with any word that is not what it should be, is refused whole: the pages are recognised
 * again, and nothing else of the book is touched.
 */

/** A kept recognition, and its file's text, which crosses to the PDF worker as it is. */
export interface KeptRecognition {
  readonly text: OcrText;
  readonly json: OcrTextJson;
}

function wordOf(value: unknown): OcrTextWord | null {
  if (!value || typeof value !== 'object') return null;
  const { text, confidence, box, inked, stroke, slant } = value as Record<string, unknown>;
  const rect = rectOf(box);
  if (!isString(text) || !isNumber(confidence) || !rect || typeof inked !== 'boolean' || !isNumber(stroke) || !isNumber(slant)) return null;
  return { text, confidence, box: rect, inked, stroke, slant };
}

function lineOf(value: unknown): OcrTextLine | null {
  if (!value || typeof value !== 'object') return null;
  const { box, baseline, words } = value as Record<string, unknown>;
  const rect = rectOf(box);
  const read = listOf(words, wordOf);
  return rect && isNumber(baseline) && read ? { box: rect, baseline, words: read } : null;
}

function pageOf(value: unknown): OcrTextPage | null {
  if (!value || typeof value !== 'object') return null;
  const { page, lines } = value as Record<string, unknown>;
  const read = listOf(lines, lineOf);
  return isNumber(page) && Number.isInteger(page) && page >= 0 && read ? { page, lines: read } : null;
}

/** The recognition the text holds; `null` where it is of another version, or anything in it is not what it should be. */
export function parseRecognition(text: string): OcrText | null {
  const value: unknown = JSON.parse(text);
  if (!value || typeof value !== 'object') return null;
  const { version, pages } = value as Record<string, unknown>;
  const read = version === OCR_TEXT_VERSION ? listOf(pages, pageOf) : null;
  if (!read || new Set(read.map((page) => page.page)).size !== read.length) return null;
  return { version: OCR_TEXT_VERSION, pages: read };
}

export class RecognitionFiles {
  constructor(private readonly disk: Disk, readonly dir: string) {}

  path(sha256: string): string {
    return `${this.dir}/${sha256}.json`;
  }

  /** The book's recognition, once the writes asked for before are done; `null` where it has none, or none that stands. */
  read(sha256: string): Promise<KeptRecognition | null> {
    return this.disk.queue.run(sha256, () => readWhole(this.disk.adapter, this.path(sha256), (json) => {
      const text = parseRecognition(json);
      return text && { text, json: json as OcrTextJson };
    }, 'recognition'));
  }

  /** Writes the recognition unless `wanted` says, once its turn has come, that it is no longer asked for. */
  write(sha256: string, json: OcrTextJson, wanted: () => boolean = () => true): Promise<void> {
    return this.disk.queue.run(sha256, async () => {
      if (wanted()) await writeWhole(this.disk.adapter, this.dir, this.path(sha256), json, this.disk.ensuredDirs);
    });
  }

  remove(sha256: string): Promise<void> {
    return this.disk.queue.run(sha256, () => this.removeNow(sha256));
  }

  removeNow(sha256: string): Promise<void> {
    return removeWhole(this.disk.adapter, this.path(sha256));
  }
}
