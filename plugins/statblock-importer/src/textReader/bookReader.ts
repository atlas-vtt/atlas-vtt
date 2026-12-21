import type { StatblockTemplate } from '../atlasModel/statblocks/model/templateTypes';
import type { BookLine, Detection, StatRecord } from '../detect/detectTypes';
import { normKey } from '../detect/textNorm';
import { fillContext } from './fill/drafts';
import { fillRecord, type RecordFacts } from './fill/fillRecord';
import type { RecordResult } from './fill/fillTypes';
import { NEARLY_ALWAYS } from '../rules/thresholds';
import type { BookMapping, VariantMapping } from './model/bookMapping';
import { deriveVariant } from './mapping/deriveMapping';
import { readingRules, readVariant, templateParts, type TemplateParts, type VariantReadings } from './align/variantContext';
import { RecordReadings } from './align/recordReadings';

/**
 * One book's reading after detection: derives the book mapping from rules and derives every record
 * from a mapping (§5.4: the mapping is the single source).
 */

export class BookReader {
  private readonly parts = new Map<string, TemplateParts>();

  /** `memo` is shared by readers of the same lines, so a record one read is not read again by another. */
  constructor(readonly lines: readonly BookLine[], readonly detection: Detection, readonly memo: RecordReadings = new RecordReadings(lines)) {}

  setTemplate(template: StatblockTemplate): TemplateParts {
    const parts = templateParts(template);
    this.parts.set(template.id, parts);
    return parts;
  }

  templatePartsOf(templateId: string): TemplateParts | undefined {
    return this.parts.get(templateId);
  }

  recordsOf(variant: string): StatRecord[] {
    return this.detection.records.filter((record) => record.variant === variant);
  }

  /** The mapping rules give, each variant read into the template `templateFor` names (unset: skipped). */
  derive(templateFor: (variant: string) => string | null): BookMapping {
    const variants: VariantMapping[] = [];
    for (const variant of this.detection.variants) {
      const templateId = templateFor(variant.id);
      const parts = templateId ? this.parts.get(templateId) : undefined;
      const records = this.recordsOf(variant.id);
      if (!templateId || !parts || !records.length) continue;
      variants.push(deriveVariant(this.lines, this.detection, variant, records, templateId, parts, this.memo).mapping);
    }
    return { variants };
  }

  readingsOf(variant: VariantMapping): VariantReadings | null {
    const parts = this.parts.get(variant.templateId);
    return parts ? readVariant(this.lines, this.recordsOf(variant.id), readingRules(this.detection, variant, parts), this.memo) : null;
  }

  /** Every record of the mapping's variants. */
  apply(mapping: BookMapping): RecordResult[] {
    return mapping.variants.flatMap((variant) => this.applyVariant(variant));
  }

  private applyVariant(variant: VariantMapping): RecordResult[] {
    const parts = this.parts.get(variant.templateId);
    const readings = this.readingsOf(variant);
    if (variant.skipped || !parts || !readings) return [];
    const context = fillContext(parts, variant, readings.vocabulary, readings.readings);
    const records = this.recordsOf(variant.id);
    const byId = new Map(readings.readings.map((reading) => [reading.record, reading]));
    const none: RecordFacts = { usualFields: new Set(), usualLabels: new Set(), sharedNames: new Set() };
    const first = records.flatMap((record) => {
      const reading = byId.get(record.id);
      return reading ? [{ record, reading, result: fillRecord(context, record, reading, none) }] : [];
    });
    const filled = new Map<string, number>();
    const names = new Map<string, number>();
    for (const { result } of first) {
      for (const [key, field] of Object.entries(result.fields)) if (field.value !== undefined) filled.set(key, (filled.get(key) ?? 0) + 1);
      names.set(normKey(result.name), (names.get(normKey(result.name)) ?? 0) + 1);
    }
    const facts: RecordFacts = {
      usualFields: new Set([...filled].filter(([, count]) => count >= NEARLY_ALWAYS * first.length).map(([key]) => key)),
      usualLabels: new Set([...readings.vocabulary.values()].filter((stats) => stats.records >= NEARLY_ALWAYS * first.length).map((stats) => stats.label)),
      sharedNames: new Set([...names].filter(([, count]) => count >= 2).map(([name]) => name)),
    };
    return first.map(({ record, reading }) => fillRecord(context, record, reading, facts));
  }
}
