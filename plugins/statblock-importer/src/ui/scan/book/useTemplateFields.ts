import type { StatblockTemplate, TemplateField } from '../../../atlasModel/statblocks/model/templateTypes';
import type { BookTemplate } from '../../../extract/extractionState';
import type { DraftStatblock } from '../../../scanJob/book/bookDraft';
import type { KindTemplates } from '../../../scanJob/kindTemplates';
import { useExtractionState } from '../useExtraction';

/** The template a statblock is drawn with: its kind's, or the book's where it names none or the vault no longer has it. */
export function templateOf(statblock: Pick<DraftStatblock, 'templateId'>, book: StatblockTemplate, kinds: KindTemplates): StatblockTemplate {
  return (statblock.templateId === null ? null : kinds[statblock.templateId]?.template.template) ?? book;
}

/** The fields of the template a statblock is drawn with; none until the templates are read. */
export function templateFields(statblock: Pick<DraftStatblock, 'templateId'> | null, book: BookTemplate | null, kinds: KindTemplates): readonly TemplateField[] {
  return statblock && book ? templateOf(statblock, book.template.template, kinds).fields : [];
}

export function useTemplateFields(statblock: Pick<DraftStatblock, 'templateId'> | null): readonly TemplateField[] {
  const book = useExtractionState((state) => state.template);
  const kinds = useExtractionState((state) => state.kindTemplates);
  return templateFields(statblock, book, kinds);
}
