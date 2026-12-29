import type { FieldMeaning, FieldValue, StatblockTemplate, TemplateBlock, TemplateField } from '../atlasModel/statblocks/model/templateTypes';
import { flattenReadingOrder } from '../atlasModel/statblocks/model/treeQueries';
import type { TokenRole, TokenValues } from '../bookSchema/schemaTypes';
import type { KeptKeys } from '../bookSchema/templateKeys';
import { fieldTypeOf } from '../scanJob/templateDraft';

/**
 * What a token takes from a statblock, as fields of its own under the name: hit points, armour, initiative, each the one
 * number the reading is sure of, or nothing. The printed lines stay in their places as the Book sets them, under keys Atlas
 * takes no number from, so a value the reading doubts never reaches a token. Pure.
 */

export type NumberedRole = Extract<TokenRole, 'hit-points' | 'armour' | 'initiative'>;
/** What the fields are called on the sheet. */
export type TokenLabels = Readonly<Record<NumberedRole, string>>;

interface TokenField { readonly role: NumberedRole; readonly key: string; readonly meaning: FieldMeaning }

/** In the order they stand under the name. */
export const TOKEN_FIELDS: readonly TokenField[] = [
  { role: 'hit-points', key: 'hp', meaning: 'hit-points' },
  { role: 'armour', key: 'ac', meaning: 'armor' },
  { role: 'initiative', key: 'initiative', meaning: 'initiative' },
];

/** The role whose number stands under `key`. */
export const roleOfKey = (key: string): NumberedRole | null => TOKEN_FIELDS.find((field) => field.key === key)?.role ?? null;

const plain = (key: string): string => key.toLowerCase().replace(/[\s_-]/g, '');

/**
 * Keys a printed line may not have: Atlas takes a token's numbers from the first, by any of their names, and draws the rest
 * in the card's header, out of the order the Book prints them in.
 */
const TAKEN: ReadonlySet<string> = new Set(['hp', 'hitpoints', 'health', 'ac', 'initiative', 'level', 'type', 'description']);

/** `keys` with every printed line moved off a key Atlas has a use of its own for; the same object where none is. */
export function printedKeys(keys: KeptKeys): KeptKeys {
  const used = new Set(Object.values(keys));
  const moved = Object.entries(keys).filter(([, key]) => TAKEN.has(plain(key)));
  if (moved.length === 0) return keys;
  return { ...keys, ...Object.fromEntries(moved.map(([property, key]) => {
    let free = `${key}_printed`;
    for (let n = 2; used.has(free); n++) free = `${key}_printed_${n}`;
    used.add(free);
    return [property, free];
  })) };
}

/** A whole number as one, dice and signed numbers as they are printed: a sign says a modifier is one. */
const asField = (value: string): FieldValue => (/^\d{1,6}$/.test(value) ? Number(value) : value.replace(/^[\u2212\u2013]/, '-'));

/** The token's numbers of a statblock under their keys; one the reading left open is absent. */
export function tokenNumbers(tokens: TokenValues): Record<string, FieldValue> {
  return Object.fromEntries(TOKEN_FIELDS.flatMap(({ role, key }) => {
    const value = tokens[role]?.value ?? null;
    return value === null ? [] : [[key, asField(value)]];
  }));
}

/** The block the armour and the initiative stand in, right under the header. */
const TOKEN_LINE = 'tokenrow';
const BESIDE: Readonly<Record<Exclude<NumberedRole, 'hit-points'>, string>> = { armour: 'tokenarm', initiative: 'tokenini' };

/** The template with the token's fields, for the roles its statblocks print (`tokens`, one per statblock); `keys` name the printed line that says the size. */
export function withTokenFields(template: StatblockTemplate, tokens: readonly TokenValues[], keys: KeptKeys, labels: TokenLabels): StatblockTemplate {
  const printed = TOKEN_FIELDS.filter(({ role }) => tokens.some((each) => each[role] !== undefined));
  const own = printed.map(({ role, key, meaning }): TemplateField => ({ key, label: labels[role], type: fieldTypeOf(tokens.flatMap((each) => tokenNumbers(each)[key] ?? [])), meaning }));
  const size = keys[tokens.flatMap((each) => each.size?.property ?? [])[0] ?? ''];
  const sized = template.fields.map((field): TemplateField => (field.key === size && field.type === 'text' ? { ...field, meaning: 'size' } : field));
  // Atlas draws the hit points in its header; the others stand under it.
  const beside = printed.flatMap(({ role, key }): TemplateBlock[] => (role === 'hit-points' ? [] : [{ id: BESIDE[role], type: 'stat', field: key, look: 'run-in' }]));
  const line: TemplateBlock[] = beside.length > 0 ? [{ id: TOKEN_LINE, type: 'row', blocks: beside }] : [];
  const named = sized.filter((field) => field.key === 'name' || field.key === 'image');
  const { blocks } = template.layout;
  const under = blocks.findIndex((block) => flattenReadingOrder([block]).some((part) => part.type === 'title')) + 1;
  return { ...template, fields: [...named, ...own, ...sized.filter((field) => !named.includes(field))], layout: { ...template.layout, blocks: [...blocks.slice(0, under), ...line, ...blocks.slice(under)] } };
}

/** The parts of a card's header Atlas offers that this Book has no line for: they would ask to be filled in. */
const UNPRINTED = ['level', 'type', 'description'] as const;

/** The template as its file holds it, for Atlas to draw. */
export function asAtlasFile(template: StatblockTemplate): Readonly<Record<string, unknown>> {
  return { ...template, header: { hidden: printsRole(template, 'hit-points') ? UNPRINTED : [...UNPRINTED, 'hp'] } };
}

/** The template as the strip has Atlas draw it: the token's numbers stand above the sheet, each beside its print, so the sheet leaves them out. */
export function asSheetFile(template: StatblockTemplate): Readonly<Record<string, unknown>> {
  return { ...template, header: { hidden: [...UNPRINTED, 'hp'] }, layout: { ...template.layout, blocks: template.layout.blocks.filter((block) => block.id !== TOKEN_LINE) } };
}

/** The statblocks of this template have a number for the role. */
export const printsRole = (template: Pick<StatblockTemplate, 'fields'>, role: NumberedRole): boolean => template.fields.some((field) => field.key === TOKEN_FIELDS.find((each) => each.role === role)?.key);
