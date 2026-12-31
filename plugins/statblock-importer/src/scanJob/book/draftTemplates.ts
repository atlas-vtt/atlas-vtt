import type { BookTemplate, ExtractionState } from '../../extract/extractionState';
import { ownTemplates } from '../../ownSchema/ownTemplates';
import { kindTemplatesOf, type KindTemplates } from '../kindTemplates';
import { templateFor } from '../scanCreate';
import type { FitTemplate } from '../templateFit';
import type { ReadStatblock } from '../scanJobTypes';
import { readStatblocks, type BookDraft } from './bookDraft';

/** The templates a Draft's notes name, the book's and its other kinds': made of the Book itself where it was read by its own print, else of the vault's (`templates`). Pure. */
export function draftTemplates(draft: BookDraft, statblocks: readonly ReadStatblock[], templates: readonly FitTemplate[], fits: ExtractionState['fits'], unnamed: string): { readonly template: BookTemplate | null; readonly kindTemplates: KindTemplates } {
  if (draft.schema) return ownTemplates(draft, draft.schema, templates, unnamed);
  const template = templateFor({ statblocks, templates, fits, templateId: draft.templateId, mode: draft.createMode, fileName: draft.pdf.fileName, unnamed });
  return { template, kindTemplates: kindTemplatesOf(readStatblocks(draft), templates, draft.createMode, unnamed, template.made ? [template.template] : []) };
}
