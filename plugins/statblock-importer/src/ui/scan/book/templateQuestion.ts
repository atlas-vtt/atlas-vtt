import { labelFromKey } from '../../../atlasModel/statblocks/model/fieldKeys';
import { formatList, t } from '../../../i18n';
import type { BookDraft } from '../../../scanJob/book/bookDraft';
import type { KindTemplates } from '../../../scanJob/kindTemplates';
import { suggestedTemplate, type FitTemplate, type KeyCount, type TemplateFit } from '../../../scanJob/templateFit';

/**
 * What the import options say of the templates the notes name: the keys the chosen template and those of the book's
 * other kinds have no field for, which a copy of each may take, or the template made from the book for another
 * system. Pure.
 */

/** A template the notes name, by its name, and the keys it has no field for. */
export interface Lacking {
  readonly template: string;
  readonly lacks: readonly KeyCount[];
}

export type TemplateQuestion =
  /** The chosen template, the book's first, then its other kinds' where they lack fields. */
  | { readonly kind: 'lacks'; readonly lacking: readonly Lacking[] }
  /** A template is made from the book, laid out like the template named `like` where one holds the statblocks well. */
  | { readonly kind: 'made'; readonly like: string | null };

/** `null` where every template the notes name has a field for every key: nothing to ask or say. */
export function templateQuestion(draft: Pick<BookDraft, 'templateId'>, templates: readonly FitTemplate[], fits: readonly TemplateFit[], kinds: KindTemplates): TemplateQuestion | null {
  const chosen = templates.find((template) => template.id === draft.templateId);
  if (!chosen) {
    const like = suggestedTemplate(fits);
    return { kind: 'made', like: templates.find((template) => template.id === like)?.name ?? null };
  }
  const book: Lacking = { template: chosen.name, lacks: fits.find((fit) => fit.templateId === chosen.id)?.lacks ?? [] };
  const lacking = [book, ...Object.values(kinds).map((kind) => ({ template: kind.name, lacks: kind.lacks }))].filter((each) => each.lacks.length > 0);
  return lacking.length > 0 ? { kind: 'lacks', lacking } : null;
}

/** Keys named one by one before the rest are counted. */
const NAMED_LACKS = 3;

/** "Lair xp (31 statblocks), Habitat (12) and 4 more": the keys a template has no field for. */
export function lackList(lacks: readonly KeyCount[]): string {
  const sorted = [...lacks].sort((a, b) => b.statblocks - a.statblocks);
  const named = sorted.slice(0, sorted.length > NAMED_LACKS + 1 ? NAMED_LACKS : sorted.length);
  const items = named.map((lack, index) => t(index === 0 ? 'book.saveDialog.lackFirst' : 'book.saveDialog.lack', { label: labelFromKey(lack.key), count: lack.statblocks }));
  if (sorted.length > named.length) items.push(t('scan.fit.lackMore', { count: sorted.length - named.length }));
  return formatList(items);
}
