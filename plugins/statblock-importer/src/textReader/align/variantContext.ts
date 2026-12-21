import type { FieldKey, StatblockTemplate } from '../../atlasModel/statblocks/model/templateTypes';
import { fieldLexicon, nameScore, SYNONYM, type FieldLexicon } from './fieldLexicon';
import { labelVocabulary, type LabelStats } from './labelVocabulary';
import { compileReader, type PatternReader } from './patternReader';
import type { ReadingRules, RecordReading } from './readingTypes';
import { readOwnRecord, type RecordReadings } from './recordReadings';
import { readTableRow } from './tableReading';
import type { BookLine, Detection, StatRecord } from '../../detect/detectTypes';
import { splitNamePrefixes } from './namePrefixes';
import { normKey } from '../../detect/textNorm';
import { templateModel, type TemplateModel } from '../model/templateModel';
import type { VariantMapping } from '../model/bookMapping';

/**
 * Everything the filling of one variant reads: the template model, lexicon and readers, built once
 * per template, and every record read into pairs, slots and entries by the variant's reading rules.
 */

export interface TemplateParts {
  readonly model: TemplateModel;
  readonly lexicon: FieldLexicon;
  /** By field: the reader of the block it shows in, where that block has a pattern. */
  readonly readers: ReadonlyMap<FieldKey, PatternReader>;
  /** Readers of patterns with literals to anchor on: what slot lines and rare labels are tried with. */
  readonly lineReaders: readonly PatternReader[];
  /** Score slot words ("str", "strength") of the template's score tables. */
  readonly scoreLabels: ReadonlySet<string>;
}

export function templateParts(template: StatblockTemplate): TemplateParts {
  const model = templateModel(template);
  const readers = new Map<FieldKey, PatternReader>();
  const lineReaders: PatternReader[] = [];
  for (const key of model.order) {
    for (const shown of model.shownIn.get(key) ?? []) {
      // A label's value is read with the pattern of the stat that shows it; line patterns read slot lines.
      if (!shown.pattern || readers.has(key) || shown.type !== 'stat' || shown.fields[0] !== key) continue;
      // A bare `{hp}` reads anything: only a pattern with literals or several fields is a second reading.
      const reader = compileReader(shown.pattern, model.fields, template.lookups);
      if (reader && (reader.anchored || reader.fields.length > 1)) readers.set(key, reader);
    }
  }
  for (const shown of model.linePatterns) {
    const reader = shown.pattern ? compileReader(shown.pattern, model.fields, template.lookups) : null;
    if (reader?.anchored && !lineReaders.some((known) => known.pattern === reader.pattern)) lineReaders.push(reader);
  }
  const scoreLabels = new Set(model.scores.flatMap((table) => table.slots.flatMap((slot) => [normKey(slot), normKey(slot).slice(0, 3)])));
  return { model, lexicon: fieldLexicon(model), readers, lineReaders, scoreLabels };
}

/** The markdown field a lede fills: one named "description", else the template's only markdown field. */
export function descriptionField(parts: TemplateParts): FieldKey | null {
  const markdown = parts.model.order.filter((key) => parts.model.fields.get(key)?.type === 'markdown');
  return markdown.find((key) => nameScore('description', parts.lexicon.get(key) ?? new Map()) >= SYNONYM) ?? (markdown.length === 1 ? markdown[0] ?? null : null);
}

export function readingRules(detection: Detection, variant: Pick<VariantMapping, 'labels' | 'entryLook' | 'besideLabels'>, parts: TemplateParts): ReadingRules {
  // Words beside numbers are labels only where they stand beside a number (`besidePairs`), never as styled runs.
  const labels = new Set([...detection.labels.lead, ...variant.labels.flatMap((rule) => (rule.fieldOrder ? [] : [rule.label]))]);
  const orderLabels = new Set(variant.labels.flatMap((rule) => (rule.fieldOrder && !labels.has(rule.label) ? [rule.label] : [])));
  return {
    labels,
    ...(orderLabels.size ? { orderLabels } : {}),
    beside: variant.besideLabels ? new Set(detection.labels.beside) : new Set<string>(),
    side: detection.labels.side,
    labelInks: new Set(detection.labels.styles),
    entryLook: variant.entryLook,
    scoreLabels: parts.scoreLabels,
  };
}

export interface VariantReadings {
  readonly readings: readonly RecordReading[];
  readonly vocabulary: ReadonlyMap<string, LabelStats>;
}

/** `memo`, where given, holds the readings already made of records of these `lines`. */
export function readVariant(lines: readonly BookLine[], records: readonly StatRecord[], rules: ReadingRules, memo?: RecordReadings): VariantReadings {
  const read = records.map((record) => {
    if (record.shape === 'table-row') return readTableRow(record);
    return memo ? memo.read(record, rules) : readOwnRecord(lines, record, rules);
  });
  const looks = new Set(records.flatMap((record) => lines[record.nameLines[0] ?? -1]?.look ?? []));
  const names = splitNamePrefixes(read.map((reading) => reading.name), lines.filter((line) => looks.has(line.look)).map((line) => line.text));
  const readings = read.map((reading, index) => {
    const { name, count } = names[index] ?? { name: reading.name, count: null };
    return { ...reading, name, ...(count ? { nameCount: count } : {}) };
  });
  return { readings, vocabulary: labelVocabulary(readings) };
}
