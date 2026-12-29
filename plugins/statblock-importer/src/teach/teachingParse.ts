import { isPlainRecord } from '../atlasModel/statblocks/values/fieldValueOf';
import { isNumber, listOf, rectOf } from '../store/fileParse';
import type { BookCorrection } from '../ownSchema/bookCorrection';
import { bookCorrectionOf } from '../ownSchema/correctionParse';
import type { BoxAnswer, BoxedStatblock, BoxPart } from '../textReader/teach/boxes/boxTypes';
import type { DraggedWord, FieldFix, FixValue } from '../textReader/teach/fixes/fixTypes';
import type { BookTeaching, KeptTeaching, UnreadFix } from './bookTeaching';

/**
 * A teaching record read back from its file as untrusted data: `null` where a box or an answer is not
 * what it should be. A fix this version cannot read (a later version may know more kinds of fix) is
 * left out of the teaching with an error logged, and kept with its place to be written back, so a
 * device on an older version loses none of what was taught on a newer one. Pure but for that log.
 */

/** A teaching as read: the record, and the fixes in it this version could not read. */
export interface ReadTeaching {
  readonly teaching: BookTeaching;
  readonly unread: readonly UnreadFix[];
}

function partOf(value: unknown): BoxPart | null {
  if (!isPlainRecord(value) || !isNumber(value.page) || !Number.isInteger(value.page) || value.page < 0) return null;
  const rect = rectOf(value.rect);
  return rect && rect[2] > rect[0] && rect[3] > rect[1] ? { page: value.page, rect } : null;
}

export function statblockOf(value: unknown): BoxedStatblock | null {
  const parts = isPlainRecord(value) ? listOf(value.parts, partOf) : null;
  return isPlainRecord(value) && parts && parts.length > 0 ? { ...(typeof value.id === 'string' ? { id: value.id } : {}), parts, ...(value.exact === true ? { exact: true as const } : {}) } : null;
}

function answerOf(value: unknown): BoxAnswer | null {
  if (!isPlainRecord(value)) return null;
  const candidate = statblockOf(value.candidate);
  if (!candidate) return null;
  if (value.verdict === 'yes' || value.verdict === 'no') return { candidate, verdict: value.verdict };
  const to = value.verdict === 'adjust' ? statblockOf(value.to) : null;
  return to ? { candidate, verdict: 'adjust', to } : null;
}

function wordOf(value: unknown): DraggedWord | null {
  const at = partOf(value);
  if (!at || !isPlainRecord(value) || typeof value.text !== 'string' || value.text.trim() === '' || !isNumber(value.line) || !Number.isInteger(value.line) || value.line < 0) return null;
  return { text: value.text, page: at.page, line: value.line, rect: at.rect };
}

function fixValueOf(value: unknown): FixValue | null {
  if (!isPlainRecord(value)) return null;
  if (value.kind === 'none' || value.kind === 'right') return { kind: value.kind };
  if (value.kind === 'typed') return typeof value.text === 'string' ? { kind: 'typed', text: value.text } : null;
  const words = value.kind === 'region' ? listOf(value.words, wordOf) : null;
  return words && words.length > 0 ? { kind: 'region', words } : null;
}

function fixOf(value: unknown): FieldFix | null {
  if (!isPlainRecord(value) || typeof value.key !== 'string' || value.key === '') return null;
  const statblock = statblockOf(value.statblock);
  const fixed = fixValueOf(value.value);
  return statblock && fixed ? { statblock, key: value.key, value: fixed } : null;
}

export function teachingOf(value: unknown): ReadTeaching | null {
  if (!isPlainRecord(value) || value.version !== 1) return null;
  const boxes = listOf(value.boxes, statblockOf);
  const answers = listOf(value.answers, answerOf);
  if (!boxes || !answers || (value.fixes !== undefined && !Array.isArray(value.fixes))) return null;
  if (value.fixes === undefined) return { teaching: { version: 1, boxes, answers }, unread: [] };
  const fixes: FieldFix[] = [];
  const corrections: BookCorrection[] = [];
  const unread: UnreadFix[] = [];
  value.fixes.forEach((raw: unknown, at) => {
    const fix = fixOf(raw);
    const correction = fix ? null : bookCorrectionOf(raw, statblockOf);
    if (fix) fixes.push(fix);
    else if (correction) corrections.push(correction);
    else unread.push({ at, fix: raw });
  });
  if (unread.length > 0) console.error(`[Atlas Books] ${unread.length} fixed values of this book's teaching could not be read; they are kept in its file as they are`);
  return { teaching: { version: 1, boxes, answers, fixes, ...(corrections.length > 0 ? { corrections } : {}) }, unread };
}

export function parseTeaching(text: string): ReadTeaching | null {
  try {
    return teachingOf(JSON.parse(text));
  } catch {
    return null;
  }
}

/**
 * What a kept teaching's file holds: the record, with the fixes this version could not read back in their places. The
 * corrections stand among the fixes: a plugin older than they are reads them as fixes of a later version and writes them back.
 */
export function teachingFile({ teaching, unread = [] }: KeptTeaching): BookTeaching | (Omit<BookTeaching, 'fixes' | 'corrections'> & { readonly fixes: readonly unknown[] }) {
  const { corrections = [], ...record } = teaching;
  if (unread.length === 0 && corrections.length === 0) return record;
  const fixes: unknown[] = [...(record.fixes ?? []), ...corrections];
  for (const { at, fix } of [...unread].sort((a, b) => a.at - b.at)) fixes.splice(Math.min(at, fixes.length), 0, fix);
  return { ...record, fixes };
}
