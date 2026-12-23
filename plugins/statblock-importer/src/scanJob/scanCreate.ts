import { parseTemplate } from '../atlasModel/statblocks/format/parseTemplate';
import type { TemplateField } from '../atlasModel/statblocks/model/templateTypes';
import { withoutExtension } from './noteNames';
import type { CreateMode } from '../extract/extractionState';
import type { ReadStatblock } from './scanJobTypes';
import { extendedTemplate, fieldFor, freshTemplate, valuesOf } from './templateDraft';
import { CLOSE_SHARE, keyCounts, type FitTemplate, type KeyCount, type TemplateFit } from './templateFit';
import { freeTemplateName } from '../atlas/vaultTemplates';

/**
 * The template a book's notes name: the chosen one, a copy of it with the fields it lacks, or a new
 * one made from the statblocks. A made one is written when the book is saved.
 */

/** What the choice of a template is made from. */
export interface TemplateInput {
  readonly statblocks: readonly ReadStatblock[];
  readonly templates: readonly FitTemplate[];
  readonly fits: readonly TemplateFit[];
  readonly templateId: string | null;
  readonly mode: CreateMode;
  /** The PDF's file name: a new template is named after it. */
  readonly fileName: string;
  /** What a template without a name is called. */
  readonly unnamed: string;
}

/** The parsed form of a template this run made: what Atlas will read from the file. */
function madeTemplate(raw: Record<string, unknown>, name: string): FitTemplate {
  const parsed = parseTemplate(raw);
  if (!parsed.template || parsed.status !== 'ok') throw new Error(parsed.problems[0] ?? 'The template could not be made.');
  return { id: parsed.template.id, name, builtIn: false, template: parsed.template, raw };
}

/**
 * The template `mode` asks for; a made one is not written yet. A new template is laid out like the
 * template that holds the statblocks best, which is how their book prints them, with a field for
 * every key that one lacks; only where no template holds enough is it one plain line per key.
 */
export function templateFor(input: TemplateInput): { template: FitTemplate; made: boolean } {
  const { statblocks, templates, mode } = input;
  const counts = keyCounts(statblocks);
  const order = counts.map((count) => count.key);
  const fieldsOf = (keys: readonly KeyCount[]): TemplateField[] => keys.map((count) => fieldFor(count.key, valuesOf(statblocks, count.key)));
  const chosen = templates.find((template) => template.id === input.templateId) ?? null;
  if (mode === 'new' || !chosen) {
    const name = freeTemplateName(withoutExtension(input.fileName), templates, input.unnamed);
    const best = input.fits[0];
    const alike = best && best.share >= CLOSE_SHARE ? templates.find((template) => template.id === best.templateId) : undefined;
    if (!best || !alike) return { template: madeTemplate({ ...freshTemplate(name, fieldsOf(counts)) }, name), made: true };
    return { template: madeTemplate(extendedTemplate(alike, name, fieldsOf(best.lacks), Math.random, order), name), made: true };
  }
  const lacks = input.fits.find((fit) => fit.templateId === chosen.id)?.lacks ?? [];
  if (mode === 'with' || lacks.length === 0) return { template: chosen, made: false };
  const name = freeTemplateName(chosen.name, templates, input.unnamed);
  return { template: madeTemplate(extendedTemplate(chosen, name, fieldsOf(lacks), Math.random, order), name), made: true };
}
