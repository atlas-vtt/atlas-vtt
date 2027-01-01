import type { FieldValue } from '../atlasModel/statblocks/model/templateTypes';
import type { RecordPlace } from '../detect/recordPlace';
import { unionRect, type Rect } from '../geometry/rect';
import type { RecordResult } from './fill/fillTypes';
import { detailDoubt, type Doubt } from '../scanJob/doubtKind';
import { wholePoints, type FieldRegions } from '../scanJob/fieldRegions';
import { FIVE_E_TEMPLATE_ID, fiveEValues } from '../scanJob/fiveEValues';
import type { ReadStatblock, StatblockFields } from '../scanJob/scanJobTypes';

/**
 * The records a book's text was read into, as the book's statblocks: in the order of the book, each
 * on the page its name is on with the box around its lines, its values keyed as the template of its
 * kind keys them (and shaped as the scan reader shapes them where that is the 5E template), where on
 * that page each value was read, and its doubts on the values they are about. The kind with the most statblocks gives the book its
 * template; a statblock of a kind read into another template names that one. Pure.
 */

export interface TextRecords {
  /** Record ids in the order of the book. */
  readonly order: readonly string[];
  readonly results: readonly RecordResult[];
  readonly places: Readonly<Record<string, RecordPlace>>;
  /** The template each kind of statblock (a variant) was read into. */
  readonly templates: Readonly<Record<string, string>>;
}

function valuesOf(result: RecordResult): Record<string, FieldValue> {
  const values: Record<string, FieldValue> = {};
  for (const [key, field] of Object.entries(result.fields)) if (field.value !== undefined) values[key] = field.value;
  if (values.name === undefined && result.name) values.name = result.name;
  return values;
}

/** Where each value was read on the record's page: per key, one rectangle per line its spans stand in there. */
function regionsOf(result: RecordResult, place: RecordPlace): FieldRegions | undefined {
  const regions: Record<string, Rect[]> = {};
  for (const [key, field] of Object.entries(result.fields)) {
    const lines = new Map<number, Rect>();
    for (const id of field.value === undefined ? [] : field.sources) {
      const span = place.spans[id];
      if (span) lines.set(span.line, unionRect(lines.get(span.line) ?? span.box, span.box));
    }
    if (lines.size > 0) regions[key] = [...lines.values()].map(wholePoints);
  }
  return Object.keys(regions).length > 0 ? regions : undefined;
}

/** Saves of the 5E template worked out from the ability table, where it prints none of its own, were read where the scores were. */
function withWorkedOutSaves(regions: FieldRegions | undefined): FieldRegions | undefined {
  return regions?.stats && !regions.saves ? { ...regions, saves: regions.stats } : regions;
}

/** A value read with little certainty or that does not fit its field, and each value of a field of the template no field took. */
function doubtsOf(result: RecordResult): Doubt[] {
  const fields = Object.entries(result.fields).flatMap(([key, field]) => {
    if (field.status === 'check') return [detailDoubt('field-check', key)];
    return field.status === 'misfit' ? [detailDoubt('field-misfit', key)] : [];
  });
  return [...fields, ...result.leftOut.map((text) => detailDoubt('stray', text))];
}

/** The Book's template: that of the kind most statblocks are of; `others`: the templates of those read without records. */
export function bookTemplate(read: Pick<TextRecords, 'results' | 'templates'> & { readonly others?: readonly string[] }): string | null {
  const counts = new Map<string, number>();
  for (const template of read.others ?? []) counts.set(template, (counts.get(template) ?? 0) + 1);
  for (const result of read.results) {
    const template = read.templates[result.variant];
    if (template) counts.set(template, (counts.get(template) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

/** A record's values as a statblock read into `template` shows them: shaped as the scan reader shapes them where that is the 5E template. */
export function shownFields(result: RecordResult, template: string | null | undefined): StatblockFields {
  return template === FIVE_E_TEMPLATE_ID ? fiveEValues(valuesOf(result)) : valuesOf(result);
}

/** One record read as a statblock on its page, keyed as `template` keys it, which it names where that is not the Book's (`book`). */
export function textStatblock(id: string, result: RecordResult, place: RecordPlace, template: string | undefined, book: string | null): ReadStatblock {
  const fiveE = template === FIVE_E_TEMPLATE_ID;
  const fields = shownFields(result, template);
  const regions = fiveE && fields.saves !== undefined ? withWorkedOutSaves(regionsOf(result, place)) : regionsOf(result, place);
  return {
    id,
    page: place.page,
    rect: place.rect,
    ...(place.continuation ? { continuation: place.continuation } : {}),
    fields,
    doubts: doubtsOf(result),
    ...(regions ? { regions } : {}),
    ...(template && template !== book ? { templateId: template } : {}),
  };
}

export function textStatblocks(read: TextRecords): ReadStatblock[] {
  const book = bookTemplate(read);
  const at = new Map(read.order.map((id, index) => [id, index]));
  const placed = read.results.flatMap((result) => {
    const place = read.places[result.record];
    return place ? [{ result, place }] : [];
  });
  placed.sort((a, b) => (at.get(a.result.record) ?? 0) - (at.get(b.result.record) ?? 0));
  return placed.map(({ result, place }, index) => textStatblock(`statblock-${index}`, result, place, read.templates[result.variant], book));
}
