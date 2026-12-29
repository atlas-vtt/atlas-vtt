import { parseTemplate } from '../atlasModel/statblocks/format/parseTemplate';
import type { StatblockTemplate, TemplateBlock } from '../atlasModel/statblocks/model/templateTypes';
import { isPlainRecord } from '../atlasModel/statblocks/values/fieldValueOf';
import { freeTemplateName } from '../atlas/vaultTemplates';
import type { BookTemplate } from '../extract/extractionState';
import type { BookDraft } from '../scanJob/book/bookDraft';
import type { KindTemplates } from '../scanJob/kindTemplates';
import { withoutExtension } from '../scanJob/noteNames';
import { templateFileText } from '../scanJob/templateDraft';
import type { FitTemplate } from '../scanJob/templateFit';
import type { BookSchema } from './bookSchemaRecord';
import { grafted } from './heldTemplates';
import { steadyRandom } from './stableTemplates';
import { asAtlasFile } from './tokenFields';

/** The templates made of a Book as an import writes them: one file a kind, named after the Book, brought up to date by a later import. */

const fileName = (path: string): string => withoutExtension(path.slice(path.lastIndexOf('/') + 1));

export interface OwnTemplates {
  /** The template of a statblock nothing names one for; `null` before any is made. */
  readonly template: BookTemplate | null;
  readonly kindTemplates: KindTemplates;
}

/** The kinds a ticked statblock is of come first, so the first file is the Book's plain name. `unnamed`: what a Book without a name is called. */
export function ownTemplates({ statblocks, saved, pdf }: Pick<BookDraft, 'statblocks' | 'saved' | 'pdf'>, schema: BookSchema, library: readonly FitTemplate[], unnamed: string): OwnTemplates {
  const ticked = new Set(statblocks.flatMap((statblock) => (statblock.included ? [statblock.templateId] : [])));
  const written = new Map(saved.flatMap((file) => (file.of.kind === 'template' && file.of.for !== undefined ? [[file.of.for, fileName(file.path)] as const] : [])));
  const taken = [...library];
  const kinds: Record<string, KindTemplates[string]> = {};
  for (const template of [...schema.templates].sort((a, b) => Number(ticked.has(b.id)) - Number(ticked.has(a.id)))) {
    const name = written.get(template.id) ?? freeTemplateName(withoutExtension(pdf.fileName), taken, unnamed);
    const made: FitTemplate = { id: template.id, name, builtIn: false, template, raw: asAtlasFile(template) };
    taken.push(made);
    kinds[template.id] = { template: made, made: true, own: true, name, lacks: [] };
  }
  return { template: Object.values(kinds)[0] ?? null, kindTemplates: kinds };
}

const listOf = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);

/** The template file the user changed in Atlas, with a field and its line, in its place, for every key a later reading of the Book uses that it lacks; `null` where it has them all or is no template. */
export function withNewFields(text: string, template: StatblockTemplate): string | null {
  let theirs: unknown;
  try {
    theirs = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isPlainRecord(theirs) || !isPlainRecord(theirs.layout) || !parseTemplate(theirs).template) return null;
  const has = new Set(listOf(theirs.fields).flatMap((field) => (isPlainRecord(field) && typeof field.key === 'string' ? [field.key] : [])));
  const lacks = template.fields.filter((field) => !has.has(field.key));
  if (lacks.length === 0) return null;
  const keys = new Set(lacks.map((field) => field.key));
  const { header, layout } = asAtlasFile(template);
  const blocks = grafted(listOf(theirs.layout.blocks) as readonly TemplateBlock[], layout.blocks, keys, steadyRandom());
  // Atlas draws the hit points in the header, where a Book that printed none had them hidden.
  const hidden = isPlainRecord(theirs.header) ? { header: { ...theirs.header, hidden: listOf(theirs.header.hidden).filter((part) => typeof part !== 'string' || !keys.has(part) || header.hidden.includes(part)) } } : {};
  return templateFileText({ ...theirs, ...hidden, fields: [...listOf(theirs.fields), ...lacks], layout: { ...theirs.layout, blocks } });
}
