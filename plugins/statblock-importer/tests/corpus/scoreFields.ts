import type { StatblockTemplate } from '../../src/atlasModel/statblocks/model/templateTypes';
import { parseTemplate } from '../../src/atlasModel/statblocks/format/parseTemplate';
import { BUILT_IN_TEMPLATES } from '../../src/atlasModel/statblocks/presets';
import type { RecordResult } from '../../src/textReader/fill/fillTypes';
import type { BookMapping } from '../../src/textReader/model/bookMapping';
import type { BookReader } from '../../src/textReader/bookReader';
import { corpusTemplate, type GoldenStatblock, type HarnessBook } from './corpusBooks';
import type { Matched } from './matchGolden';
import { asText, sameValue } from './sameValue';

/** Field metrics of one reading against the goldens (§12.3), per book and per field. */

export function loadTemplate(id: string): StatblockTemplate | null {
  if (id.startsWith('builtin:')) return BUILT_IN_TEMPLATES.find((entry) => entry.id === id)?.template ?? null;
  const text = corpusTemplate(id);
  return text ? parseTemplate(text).template : null;
}

/** Each detected variant read into the template of the golden variant most of its records are. */
export function templateChoice(matched: Matched, harness: HarnessBook, reader: BookReader): Map<string, string> {
  const votes = new Map<string, Map<string, number>>();
  for (const { golden, record } of matched.pairs) {
    const counts = votes.get(record.variant) ?? new Map<string, number>();
    counts.set(golden.variant, (counts.get(golden.variant) ?? 0) + 1);
    votes.set(record.variant, counts);
  }
  const choice = new Map<string, string>();
  for (const [variant, counts] of votes) {
    const [golden] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? [''];
    const templateId = harness.templates[golden];
    if (!templateId) continue;
    const template = loadTemplate(templateId);
    if (!template) continue;
    if (!reader.templatePartsOf(template.id)) reader.setTemplate(template);
    choice.set(variant, template.id);
  }
  return choice;
}

export interface FieldScore {
  total: number;
  right: number;
  written: number;
  wrongUnflagged: number;
  readyTotal: number;
  readyRight: number;
  entriesTotal: number;
  entriesRight: number;
  privateUse: number;
  /** Fields the results hold (values and missing ones), and how many of them are flagged (not `ok`). */
  shown: number;
  flagged: number;
  readonly perField: Map<string, { total: number; right: number; unflagged: number; flagged: number }>;
  readonly fails: Map<string, string[]>;
  /** Every wrong value that is not flagged, for `ASI_UNFLAGGED`. */
  readonly unflagged: string[];
}

export function emptyScore(): FieldScore {
  return { total: 0, right: 0, written: 0, wrongUnflagged: 0, readyTotal: 0, readyRight: 0, entriesTotal: 0, entriesRight: 0, privateUse: 0, shown: 0, flagged: 0, perField: new Map(), fails: new Map(), unflagged: [] };
}

const PRIVATE_USE = /[\ue000-\uf8ff]/gu;

/** A template's fields by key, as the scoring reads their types. */
export type TemplateFields = ReadonlyMap<string, { type: StatblockTemplate['fields'][number]['type'] }>;

/** The fields of a template the reader holds. */
export function readerFields(reader: BookReader): (templateId: string) => TemplateFields | undefined {
  return (templateId) => reader.templatePartsOf(templateId)?.model.fields;
}

export function scoreResults(score: FieldScore, pairs: Matched['pairs'], results: readonly RecordResult[], fieldsOf: (templateId: string) => TemplateFields | undefined, mapping: BookMapping, skip: ReadonlySet<string> = new Set()): void {
  const byRecord = new Map(results.map((result) => [result.record, result]));
  for (const { golden, record } of pairs) {
    if (skip.has(golden.key)) continue;
    const result = byRecord.get(record.id);
    const templateId = mapping.variants.find((variant) => variant.id === record.variant)?.templateId ?? '';
    const fields = fieldsOf(templateId);
    if (!result || !fields) continue;
    for (const field of Object.values(result.fields)) {
      if (field.key === 'image') continue;
      score.shown++;
      if (field.status !== 'ok') score.flagged++;
      if (field.value !== undefined) score.privateUse += (JSON.stringify(field.value).match(PRIVATE_USE) ?? []).length;
    }
    scoreRecord(score, golden, result, fields);
  }
}

function scoreRecord(score: FieldScore, golden: GoldenStatblock, result: RecordResult, fields: TemplateFields): void {
  for (const [key, truth] of Object.entries(golden.fields)) {
    const field = fields.get(key);
    if (!field || truth === null || truth === '' || (Array.isArray(truth) && !truth.length) || key === 'image') continue;
    const mine = result.fields[key];
    const right = sameValue(truth, mine?.value, field.type, key);
    score.total++;
    if (right) score.right++;
    if (mine?.value !== undefined) score.written++;
    if (mine?.value !== undefined && !right && mine.status === 'ok') {
      score.wrongUnflagged++;
      score.unflagged.push(field.type === 'entries' ? `${key}: ${entryDiff(golden.name, truth, mine.value, mine.status)}` : `${golden.name} ${key}: want ${JSON.stringify(truth).slice(0, 300)} got ${JSON.stringify(mine.value).slice(0, 300)}`);
    }
    if (result.bucket === 'ready') {
      score.readyTotal++;
      if (right) score.readyRight++;
    }
    if (field.type === 'entries') {
      score.entriesTotal++;
      if (right) score.entriesRight++;
    }
    const entry = score.perField.get(key) ?? { total: 0, right: 0, unflagged: 0, flagged: 0 };
    if (mine && mine.status !== 'ok') entry.flagged++;
    entry.total++;
    if (right) entry.right++;
    if (mine?.value !== undefined && !right && mine.status === 'ok') entry.unflagged++;
    score.perField.set(key, entry);
    if (!right) {
      const fails = score.fails.get(key) ?? [];
      if (fails.length < Math.max(4, Number(process.env.ASI_SHOW ?? 0))) fails.push(field.type === 'entries' ? entryDiff(golden.name, truth, mine?.value, mine?.status) : `${golden.name}: want ${JSON.stringify(truth).slice(0, 160)} got ${String(JSON.stringify(mine?.value)).slice(0, 160)} [${mine?.status ?? 'none'}]`);
      score.fails.set(key, fails);
    }
  }
  for (const [key, mine] of Object.entries(result.fields)) {
    if (key in golden.fields || mine.value === undefined || mine.status !== 'ok' || key === 'image') continue;
    score.wrongUnflagged++;
    score.unflagged.push(`${golden.name} ${key}: want nothing got ${JSON.stringify(mine.value).slice(0, 300)}`);
  }
}

/** The first entry that differs as `sameValue` compares, with both lists of names. */
function entryDiff(name: string, truth: unknown, mine: unknown, status: string | undefined): string {
  const want = Array.isArray(truth) ? truth as Record<string, unknown>[] : [];
  const got = Array.isArray(mine) ? mine as Record<string, unknown>[] : [];
  const names = (list: Record<string, unknown>[]): string => list.map((entry) => asText(entry.name)).join(' / ');
  for (let i = 0; i < Math.max(want.length, got.length); i++) {
    if (sameValue([want[i]], [got[i]], 'entries', 'entry')) continue;
    const a = asText(want[i]?.desc ?? want[i]?.text);
    const b = asText(got[i]?.desc ?? got[i]?.text);
    let at = 0;
    while (at < a.length && a[at] === b[at]) at++;
    const from = Math.max(0, at - 30);
    return `${name} [${status ?? 'none'}] want [${names(want)}] got [${names(got)}] #${i}: \u2026${a.slice(from, at + 60)} // …${b.slice(from, at + 60)}`;
  }
  return `${name}: texts differ`;
}
