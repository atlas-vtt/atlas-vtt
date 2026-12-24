import { fieldByKey } from '../atlasModel/statblocks/model/fieldKeys';
import { isReservedKey } from '../atlasModel/statblocks/model/reservedKeys';
import type { StatblockTemplate } from '../atlasModel/statblocks/model/templateTypes';
import { isEmptyValue } from '../atlasModel/statblocks/values/emptyValue';
import type { StatblockFields } from './scanJobTypes';

/**
 * How well the vault's statblock templates hold what a book's statblocks carry: per template the
 * keys it has a field for, the keys it lacks (with how many statblocks carry each) and a share. Pure.
 */

/** A template a fit is worked out for: one built into Atlas, or a file of the vault. */
export interface FitTemplate {
  readonly id: string;
  readonly name: string;
  readonly builtIn: boolean;
  readonly template: StatblockTemplate;
  /** The template as its file holds it (a built-in: as Atlas defines it), for a copy that loses nothing. */
  readonly raw: Readonly<Record<string, unknown>>;
  /** A built-in's revision, recorded by a copy made from it. */
  readonly revision?: number;
}

/** A key of the statblocks with how many of them carry a value under it. */
export interface KeyCount {
  readonly key: string;
  readonly statblocks: number;
}

export interface TemplateFit {
  readonly templateId: string;
  readonly has: readonly KeyCount[];
  readonly lacks: readonly KeyCount[];
  /** Fields of the template no statblock fills. */
  readonly unused: number;
  /** The share of the statblocks' values the template has a field for, 0 to 1. */
  readonly share: number;
}

/** A template holding at least this share of the values lays out a template made from the book; below it, none does. */
export const CLOSE_SHARE = 0.8;

/**
 * The keys the statblocks carry, each with its count, in the order the statblocks hold them: a key
 * first seen later stands behind the key it followed there. Empty values and keys a note keeps for
 * its own markers do not count.
 */
export function keyCounts(statblocks: readonly { readonly fields: StatblockFields }[]): KeyCount[] {
  const order: string[] = [];
  const counts = new Map<string, number>();
  for (const statblock of statblocks) {
    let after = -1;
    for (const [key, value] of Object.entries(statblock.fields)) {
      if (isReservedKey(key) || isEmptyValue(value)) continue;
      const known = counts.get(key);
      if (known === undefined) {
        order.splice(after + 1, 0, key);
        after += 1;
      } else {
        after = order.indexOf(key);
      }
      counts.set(key, (known ?? 0) + 1);
    }
  }
  return order.map((key) => ({ key, statblocks: counts.get(key) ?? 0 }));
}

export function fitTemplate(counts: readonly KeyCount[], template: FitTemplate): TemplateFit {
  const fields = template.template.fields;
  const has = counts.filter((count) => fieldByKey(fields, count.key) !== undefined);
  const lacks = counts.filter((count) => fieldByKey(fields, count.key) === undefined);
  const used = new Set(has.map((count) => fieldByKey(fields, count.key)?.key));
  const total = counts.reduce((sum, count) => sum + count.statblocks, 0);
  const held = has.reduce((sum, count) => sum + count.statblocks, 0);
  return {
    templateId: template.id,
    has,
    lacks,
    unused: fields.filter((field) => !used.has(field.key)).length,
    share: total > 0 ? held / total : 0,
  };
}

/**
 * Every template's fit, the best first: the larger share, then the template the Book was read into
 * (`readFor`, the Reading's template), then a template of the vault before a built-in, then the one
 * with fewer fields left empty, then by name. A template that merely holds the same keys, such as one
 * made for another book, may draw them otherwise: the Reading's own shows them as they are meant.
 */
export function rankTemplates(counts: readonly KeyCount[], templates: readonly FitTemplate[], readFor: string | null): TemplateFit[] {
  const byId = new Map(templates.map((template) => [template.id, template]));
  return templates.map((template) => fitTemplate(counts, template)).sort((a, b) => {
    const left = byId.get(a.templateId);
    const right = byId.get(b.templateId);
    return b.share - a.share
      || Number(b.templateId === readFor) - Number(a.templateId === readFor)
      || Number(left?.builtIn ?? false) - Number(right?.builtIn ?? false)
      || a.unused - b.unused
      || (left?.name ?? '').localeCompare(right?.name ?? '');
  });
}

/** The template offered first: the best one that holds enough, or `null` for a new template. */
export function suggestedTemplate(ranked: readonly TemplateFit[]): string | null {
  const best = ranked[0];
  return best && best.share >= CLOSE_SHARE ? best.templateId : null;
}
