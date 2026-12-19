import type { BookLine, Detection, StatRecord, Variant } from '../../detect/detectTypes';
import { deriveVariant } from '../mapping/deriveMapping';
import type { TemplateParts } from '../align/variantContext';
import type { RecordReadings } from '../align/recordReadings';
import { fitScore, templateFit, tightness, type TemplateFit } from './templateFit';

/**
 * Templates ranked for a variant (§6.4) by reading: a sample of the variant's records is read into
 * each template with the rules the reading then uses, and a template ranks by how much of what the
 * records hold it reads under their own words (`fitScore`), then by the fewer fields it leaves empty
 * (`tightness`). The collection's role
 * template is preselected by the caller when it reads what the best one reads.
 */

export interface TemplateRank {
  readonly templateId: string;
  /** The share of what the book prints that the template reads (`fitScore`), as shown; it ranks. */
  readonly score: number;
  /** Breaks a tie in `score`: fewer fields left empty (`tightness`). */
  readonly tightness: number;
  /** What the book names (labels, score slots, section heads, as printed) that the template has a place for. */
  readonly matched: readonly string[];
  /** What the book names that the template has no place for. */
  readonly missing: readonly string[];
  readonly reason: string;
}

/** Records each template is tried on: enough for the book's labels to show, few enough to rank a dozen templates at once. */
export const RANK_RECORDS = 40;

/** Evenly spaced records of the variant, at most `RANK_RECORDS`, in book order. */
export function rankSample(records: readonly StatRecord[]): StatRecord[] {
  if (records.length <= RANK_RECORDS) return [...records];
  const step = records.length / RANK_RECORDS;
  return Array.from({ length: RANK_RECORDS }, (_, index) => records[Math.floor(index * step)]).filter((record): record is StatRecord => record !== undefined);
}

/** A rank as the Template step shows it: what the fit reads and leaves out, most frequent first. */
export function rankOf(fit: TemplateFit): TemplateRank {
  const named = fit.items.filter((item) => item.named).sort((a, b) => b.records - a.records || a.key.localeCompare(b.key));
  const matched = named.filter((item) => item.field).map((item) => item.printed);
  const missing = named.filter((item) => !item.field).map((item) => item.printed);
  return {
    templateId: fit.templateId,
    score: Math.round(fitScore(fit) * 1000) / 1000,
    tightness: tightness(fit),
    matched,
    missing,
    reason: `Reads ${matched.length} of the ${named.length} labels and headings of this kind; ${fit.unused.length} of its fields stay empty.`,
  };
}

export interface RankInput {
  readonly lines: readonly BookLine[];
  readonly detection: Detection;
  readonly variant: Variant;
  readonly records: readonly StatRecord[];
  readonly memo?: RecordReadings;
}

export function rankTemplates(input: RankInput, templates: readonly TemplateParts[]): TemplateRank[] {
  const sample = rankSample(input.records);
  if (!sample.length) return [];
  return templates.map((parts) => {
    const derived = deriveVariant(input.lines, input.detection, input.variant, sample, parts.model.template.id, parts, input.memo);
    return rankOf(templateFit(derived.readings.readings, derived.readings.vocabulary, derived.mapping, parts));
  }).sort((a, b) => b.score - a.score || b.tightness - a.tightness || a.templateId.localeCompare(b.templateId));
}
