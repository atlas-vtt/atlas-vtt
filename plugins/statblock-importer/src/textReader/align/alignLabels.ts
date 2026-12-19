import type { FieldKey, TemplateField } from '../../atlasModel/statblocks/model/templateTypes';
import { coerce } from '../../atlasModel/statblocks/values/valueCoercion';
import { solveWithNone } from '../assign/hungarian';
import { DICE } from '../../detect/textNorm';
import type { LabelRule } from '../model/bookMapping';
import { LABEL_RECORD_SHARE, NO_FIELD_SCORE, RARE_LABEL_MIN } from '../../rules/thresholds';
import type { TemplateModel } from '../model/templateModel';
import { entryLabelScore, EXACT, nameScore, type FieldLexicon } from './fieldLexicon';
import type { LabelStats } from './labelVocabulary';
import type { PatternReader } from './patternReader';
import { NAME_WEIGHT, TEXT_FIT } from '../../rules/weights';
import { MAJORITY } from '../../rules/thresholds';

/**
 * Labels to fields, one to one (§6.5): Hungarian over labels × fields with a "no field" column,
 * scored by how the label names the field (lexicon) and how its values fit the field's type or
 * the field's pattern reader. Labels the template lacks stay unmapped, never dropped. A label may
 * name a list field: its text is then one entry of that list, named by the label.
 */

/** Value-before stat lines: the rest goes to the attack field when most of its samples hold dice. */
const REST_DICE_SHARE = MAJORITY;

const UNALIGNED: ReadonlySet<TemplateField['type']> = new Set(['scores', 'image', 'spells']);

export function typeFit(samples: readonly string[], field: TemplateField, reader: PatternReader | undefined): number {
  if (!samples.length) return 0;
  if ((field.type === 'text' || field.type === 'markdown' || field.type === 'list' || field.type === 'entries') && !reader) return TEXT_FIT;
  const fits = samples.filter((sample) => (reader?.read(sample) ?? null) !== null || (coerce(field.type, sample, field).ok)).length;
  return fits / samples.length;
}

export interface AlignInput {
  readonly vocabulary: ReadonlyMap<string, LabelStats>;
  readonly records: number;
  readonly model: TemplateModel;
  readonly lexicon: FieldLexicon;
  /** The reader of the block each field shows in, where its pattern reads more than the bare field. */
  readonly readers: ReadonlyMap<FieldKey, PatternReader>;
  /** Labels that fill score tables, kept out of the one-to-one assignment. */
  readonly scoreLabels: ReadonlySet<string>;
}

function aligned(stats: LabelStats, input: AlignInput): boolean {
  if (stats.label === '_rest' || input.scoreLabels.has(stats.label)) return false;
  if (stats.records >= LABEL_RECORD_SHARE * input.records && stats.records >= Math.min(RARE_LABEL_MIN, input.records)) return true;
  // A rare label that names a field exactly needs only a few records (SRD Vulnerabilities).
  return stats.records >= Math.min(RARE_LABEL_MIN, input.records) && [...input.lexicon.values()].some((words) => words.get(stats.label) === EXACT);
}

export function alignLabels(input: AlignInput): LabelRule[] {
  const fields = input.model.order.filter((key) => {
    const field = input.model.fields.get(key);
    return field && key !== 'name' && !UNALIGNED.has(field.type);
  });
  const labels = [...input.vocabulary.values()].filter((stats) => aligned(stats, input) && stats.rare < stats.records);
  const scores = labels.map((stats) => fields.map((key) => {
    const field = input.model.fields.get(key);
    const words = input.lexicon.get(key) ?? new Map<string, number>();
    const name = field?.type === 'entries' ? entryLabelScore(stats.label, words) : nameScore(stats.label, words);
    if (!field || name <= 0) return 0;
    return NAME_WEIGHT * name + (1 - NAME_WEIGHT) * typeFit(stats.samples, field, input.readers.get(key));
  }));
  const solved = solveWithNone(scores.map((row) => row.map((score) => (score > 0 ? 1 - score : 2))), () => 1 - NO_FIELD_SCORE);
  const rules: LabelRule[] = labels.map((stats, index) => {
    const column = solved.columns[index] ?? -1;
    const field = column >= 0 ? fields[column] ?? null : null;
    const score = column >= 0 ? scores[index]?.[column] ?? 0 : 0;
    const reader = field ? input.readers.get(field)?.pattern : undefined;
    return {
      label: stats.label,
      printed: stats.printed,
      field,
      score,
      reason: field
        ? `"${stats.printed}" names ${input.model.fields.get(field)?.label ?? field} (${Math.round(score * 100)} %).`
        : `No field of the template is named "${stats.printed}".`,
      source: 'rules',
      ...(reader ? { reader } : {}),
    };
  });
  const rest = input.vocabulary.get('_rest');
  if (rest) {
    const dice = rest.samples.filter((sample) => DICE.test(sample)).length / Math.max(1, rest.samples.length);
    const attack = fields.find((key) => (input.lexicon.get(key)?.get('attacks') ?? 0) > 0 && !rules.some((rule) => rule.field === key));
    if (dice >= REST_DICE_SHARE && attack) {
      rules.push({ label: '_rest', printed: 'the rest of the stat line', field: attack, score: 0.9, reason: 'The stat line ends in attacks with dice.', source: 'rules' });
    }
  }
  return rules;
}
