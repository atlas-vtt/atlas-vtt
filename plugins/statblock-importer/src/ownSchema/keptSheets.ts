import { newTemplateId } from '../atlasModel/statblocks/model/templateIds';
import type { FieldType, FieldValue, StatblockTemplate } from '../atlasModel/statblocks/model/templateTypes';
import { sheetTexts } from '../bookSchema/sheetWords';
import { showingHeld } from './heldTemplates';
import { steadyRandom } from './stableTemplates';
import { asAtlasFile, tokenPart } from './tokenFields';

/**
 * The sheets of statblocks that keep an earlier reading. The Book's templates of now keep a line for every value of theirs,
 * and mostly show them as they were; where one would not, in the order it was read or at all, that statblock keeps its
 * sheet too, as a template of its own. Pure.
 */

type Fields = Readonly<Record<string, FieldValue>>;

/** What such a template is called by, which no name of a Book makes. */
const KEPT = 'kept0';
export const isKeptId = (id: string): boolean => id.includes(`-${KEPT}-`);

/** What the sheet says of the statblock, piece after piece. */
const saidOn = (template: StatblockTemplate, fields: Fields): string => JSON.stringify(sheetTexts(asAtlasFile(template), fields).filter(Boolean));

/** Whether a field of the type draws the value. */
function draws(type: FieldType | undefined, value: FieldValue): boolean {
  if (type === 'number') return typeof value === 'number';
  return Array.isArray(value) || typeof value !== 'object' || value === null ? type !== 'pairs' || typeof value === 'object' : type === 'pairs';
}

const drawnBy = (template: StatblockTemplate, fields: Fields): string => {
  const types = new Map(template.fields.map((field) => [field.key, field.type]));
  return JSON.stringify(Object.entries(fields).map(([key, value]) => draws(types.get(key), value)));
};

const showsAlike = (a: StatblockTemplate, b: StatblockTemplate, fields: Fields): boolean => saidOn(a, fields) === saidOn(b, fields) && drawnBy(a, fields) === drawnBy(b, fields);

/** The two readings of a statblock show the same, on whatever lines, and give its token the same. */
export function readsAlike(a: { readonly template: StatblockTemplate; readonly fields: Fields }, b: { readonly template: StatblockTemplate; readonly fields: Fields }): boolean {
  const words = ({ template, fields }: typeof a): string => sheetTexts(asAtlasFile(template), fields).join(' ').replace(/\s+/g, ' ').trim();
  return words(a) === words(b) && JSON.stringify(tokenPart(a.fields)) === JSON.stringify(tokenPart(b.fields));
}

export interface KeptStatblock {
  readonly id: string;
  readonly templateId: string;
  readonly fields: Fields;
  /** The keys of what a word of the user's just changed in it: those have a line on the sheet of now alone. */
  readonly changed: readonly string[];
  /** The template of now that has them. */
  readonly from: string;
}

/** The templates `now` with one more for the statblocks they would show otherwise than `before` did, and which of `kept` go by it. */
export function withKeptSheets(now: readonly StatblockTemplate[], before: readonly StatblockTemplate[], kept: readonly KeptStatblock[]): { readonly templates: readonly StatblockTemplate[]; readonly moved: ReadonlyMap<string, string> } {
  const [made, moved] = [new Map<string, StatblockTemplate>(), new Map<string, string>()];
  const random = steadyRandom();
  for (const { id, templateId, fields, changed, from } of kept) {
    const [was, is] = [before, now].map((templates) => templates.find((template) => template.id === templateId));
    const source = now.find((template) => template.id === from);
    const lacks = changed.some((key) => fields[key] !== undefined && !is?.fields.some((field) => field.key === key));
    if (!was || !is || (!lacks && (was === is || showsAlike(was, is, Object.fromEntries(Object.entries(fields).filter(([key]) => !changed.includes(key))))))) continue;
    let own = made.get(templateId);
    for (; !own || now.some((template) => template.id === own?.id);) own = { ...was, id: newTemplateId(`${templateId.replace(/-[0-9a-z]{6}$/, '')} ${KEPT}`, random) };
    made.set(templateId, showingHeld([own], source ? [source, is] : [is], [{ templateId: own.id, fields }], random)[0] ?? own);
    moved.set(id, own.id);
  }
  return { templates: made.size === 0 ? now : [...now, ...made.values()], moved };
}

