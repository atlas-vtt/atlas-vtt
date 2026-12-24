import { isPlainRecord } from '../../atlasModel/statblocks/values/fieldValueOf';
import type { LayerWord, OcrLine, OcrWord, Rect, ScanBox, ScanLook, ScanPart, TextLook } from '../../scan/scanTypes';
import { listOf } from '../../store/fileParse';
import type { ReadingCheckpoint } from './statblockReader';

/** A reader's checkpoint read back from a kept reading as untrusted data: every box is checked. Pure. */

const LOOKS: readonly TextLook[] = ['line', 'name', 'raw', 'heading'];

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const isString = (value: unknown): value is string => typeof value === 'string';
const isPage = (value: unknown): value is number => isNumber(value) && Number.isInteger(value) && value >= 0;

function rectOf(value: unknown): Rect | null {
  return isPlainRecord(value) && isNumber(value.x0) && isNumber(value.y0) && isNumber(value.x1) && isNumber(value.y1) ? { x0: value.x0, y0: value.y0, x1: value.x1, y1: value.y1 } : null;
}

function layerWordOf(value: unknown): LayerWord | null {
  const rect = rectOf(value);
  return rect && isPlainRecord(value) && isString(value.text) ? { ...rect, text: value.text } : null;
}

function ocrWordOf(value: unknown): OcrWord | null {
  const word = layerWordOf(value);
  return word && isPlainRecord(value) && isNumber(value.confidence) ? { ...word, confidence: value.confidence } : null;
}

function ocrLineOf(value: unknown): OcrLine | null {
  const rect = rectOf(value);
  if (!rect || !isPlainRecord(value) || !isString(value.text) || !isNumber(value.baseline)) return null;
  const words = listOf(value.words, ocrWordOf);
  return words ? { ...rect, text: value.text, baseline: value.baseline, words } : null;
}

function lookOf(value: unknown): ScanLook | null {
  if (!isPlainRecord(value) || !isString(value.text)) return null;
  const rect = rectOf(value.rect);
  const kind = value.kind === undefined ? undefined : LOOKS.find((look) => look === value.kind);
  if (!rect || (value.kind !== undefined && !kind)) return null;
  return { rect, text: value.text, ...(kind ? { kind } : {}) };
}

function partOf(value: unknown): ScanPart | null {
  if (!isPlainRecord(value) || (value.role !== 'header' && value.role !== 'column') || !(value.continued === undefined || value.continued === true)) return null;
  const rect = rectOf(value.rect);
  const ocr = listOf(value.ocr, ocrLineOf);
  const layer = listOf(value.layer, layerWordOf);
  const looks = value.looks === undefined ? undefined : listOf(value.looks, lookOf);
  if (!rect || !ocr || !layer || looks === null) return null;
  return { role: value.role, rect, ocr, layer, ...(looks ? { looks } : {}), ...(value.continued ? { continued: true } : {}) };
}

function boxOf(value: unknown): ScanBox | null {
  if (!isPlainRecord(value) || !isPage(value.page) || !isNumber(value.scale) || !(value.unanchored === undefined || value.unanchored === true)) return null;
  const rect = rectOf(value.rect);
  const parts = listOf(value.parts, partOf);
  if (!rect || !parts) return null;
  return { page: value.page, rect, scale: value.scale, parts, ...(value.unanchored ? { unanchored: true } : {}) };
}

function wordCountOf(value: unknown): readonly [string, number] | null {
  return Array.isArray(value) && value.length === 2 && isString(value[0]) && isNumber(value[1]) ? [value[0], value[1]] : null;
}

function pageWordsOf(value: unknown): readonly [number, readonly (readonly [string, number])[]] | null {
  if (!Array.isArray(value) || value.length !== 2 || !isPage(value[0])) return null;
  const words = listOf(value[1], wordCountOf);
  return words ? [value[0], words] : null;
}

/** A checkpoint whose boxes and words all lie before its next page; `null` for anything else. */
export function checkpointOf(value: unknown): ReadingCheckpoint | null {
  if (!isPlainRecord(value) || !isPage(value.nextPage)) return null;
  const { nextPage } = value;
  const boxes = listOf(value.boxes, boxOf);
  const vocabulary = listOf(value.vocabulary, pageWordsOf);
  const widths = Array.isArray(value.widths) && value.widths.every(isNumber) ? value.widths : null;
  if (!boxes || !vocabulary || !widths || boxes.some((box) => box.page >= nextPage) || vocabulary.some(([page]) => page >= nextPage)) return null;
  return { nextPage, boxes, vocabulary, widths };
}
