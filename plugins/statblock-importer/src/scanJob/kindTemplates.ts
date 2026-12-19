import type { BookTemplate, CreateMode } from '../extract/extractionState';
import { templateFor } from './scanCreate';
import type { ReadStatblock } from './scanJobTypes';
import { fitTemplate, keyCounts, type FitTemplate, type KeyCount } from './templateFit';

/**
 * The templates the notes of the kinds a book prints beside its main one name, by the template each kind was read
 * into: that template as it is, or a copy with a field for every key it lacks where the book's template takes them
 * too. A kind whose template the vault no longer has is left out: its notes name that template all the same. Pure.
 */

export interface KindTemplate extends BookTemplate {
  /** The template the kind was read into, as the vault names it. */
  readonly name: string;
  /** The keys its statblocks hold that the template it was read into has no field for. */
  readonly lacks: readonly KeyCount[];
}

/** By the id of the template the kind was read into. */
export type KindTemplates = Readonly<Record<string, KindTemplate>>;

/** `taken`: templates made for the book already, whose names a copy does not take. */
export function kindTemplatesOf(statblocks: readonly ReadStatblock[], templates: readonly FitTemplate[], mode: CreateMode, unnamed: string, taken: readonly FitTemplate[] = []): KindTemplates {
  const made = [...taken];
  const kinds: Record<string, KindTemplate> = {};
  const ids = new Set(statblocks.flatMap((statblock) => (statblock.templateId === undefined ? [] : [statblock.templateId])));
  for (const id of ids) {
    const chosen = templates.find((template) => template.id === id);
    if (!chosen) continue;
    const own = statblocks.filter((statblock) => statblock.templateId === id);
    const fit = fitTemplate(keyCounts(own), chosen);
    // A book whose template is made from it asks nothing of the other kinds: they keep their templates as they are.
    const kind = templateFor({ statblocks: own, templates: [...templates, ...made], fits: [fit], templateId: id, mode: mode === 'extended' ? 'extended' : 'with', fileName: chosen.name, unnamed });
    if (kind.made) made.push(kind.template);
    kinds[id] = { ...kind, name: chosen.name, lacks: fit.lacks };
  }
  return kinds;
}
