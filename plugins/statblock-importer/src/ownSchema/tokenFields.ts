import type { FieldMeaning, FieldValue, RowBlock, StatblockTemplate, TemplateBlock, TemplateField } from '../atlasModel/statblocks/model/templateTypes';
import { boundField, fieldsShownBy, flattenReadingOrder } from '../atlasModel/statblocks/model/treeQueries';
import { isEmptyValue } from '../atlasModel/statblocks/values/emptyValue';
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

/** A whole number as one, dice and signed numbers as they are printed, any dash for a minus as Atlas reads one: a sign says a modifier is one. */
export const asField = (value: string): FieldValue => (/^\d{1,6}$/.test(value) ? Number(value) : value.replace(/[\u2010\u2011\u2212\u2013](?=\d|d\d)/gi, '-'));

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

/** The template with `fields` of the token's numbers after its name, and the lines of those Atlas does not draw in its header under it. */
function withNumbers(template: StatblockTemplate, fields: readonly TemplateField[], typed = false): StatblockTemplate {
  const { blocks } = template.layout;
  const lines = TOKEN_FIELDS.flatMap(({ role, key }): TemplateBlock[] => (role === 'hit-points' || !fields.some((field) => field.key === key) ? [] : [{ id: BESIDE[role], type: 'stat', field: key, look: 'run-in', ...(typed ? { showWhen: { field: key, is: 'present' } } : {}) }]));
  const row = blocks.find((block): block is RowBlock => block.id === TOKEN_LINE && block.type === 'row');
  const under = blocks.findIndex((block) => flattenReadingOrder([block]).some((part) => part.type === 'title')) + 1;
  const now = lines.length === 0 ? blocks : row ? blocks.map((block) => (block === row ? { ...row, blocks: [...row.blocks, ...lines] } : block)) : [...blocks.slice(0, under), { id: TOKEN_LINE, type: 'row', blocks: lines } as const, ...blocks.slice(under)];
  const named = template.fields.filter((field) => field.key === 'name' || field.key === 'image');
  return { ...template, fields: [...named, ...fields, ...template.fields.filter((field) => !named.includes(field))], layout: { ...template.layout, blocks: now } };
}

const fieldsFor = (roles: readonly TokenField[], values: readonly Readonly<Record<string, FieldValue>>[], labels: TokenLabels): TemplateField[] => roles.map(({ role, key, meaning }) => ({ key, label: labels[role], type: fieldTypeOf(values.flatMap((each) => each[key] ?? [])), meaning }));

/** The template with a field and a line for each of the token's numbers `values` hold that it has none for, drawn where a statblock has it: the user typed what the Book does not print. */
export function withTypedNumbers(template: StatblockTemplate, values: readonly Readonly<Record<string, FieldValue>>[], labels: TokenLabels): StatblockTemplate {
  const lacks = TOKEN_FIELDS.filter(({ key }) => !template.fields.some((field) => field.key === key) && values.some((each) => !isEmptyValue(each[key])));
  return lacks.length === 0 ? template : withNumbers(template, fieldsFor(lacks, values, labels), true);
}

/** The template with the token's fields, for the roles its statblocks print (`tokens`, one per statblock); `keys` name the printed line that says the size. */
export function withTokenFields(template: StatblockTemplate, tokens: readonly TokenValues[], keys: KeptKeys, labels: TokenLabels): StatblockTemplate {
  const printed = TOKEN_FIELDS.filter(({ role }) => tokens.some((each) => each[role] !== undefined));
  const size = keys[tokens.flatMap((each) => each.size?.property ?? [])[0] ?? ''];
  // Atlas takes a token's numbers from these fields alone: a printed line says no meaning of its own, and one out of a list, which no block shows, is not needed.
  const shown = new Set(flattenReadingOrder(template.layout.blocks).flatMap((block) => fieldsShownBy(block)));
  const lines = template.fields.filter((field) => field.meaning === undefined || shown.has(field.key)).map(({ meaning: _taken, ...field }): TemplateField => field);
  const sized = lines.map((field): TemplateField => (field.key === size && field.type === 'text' ? { ...field, meaning: 'size' } : field));
  return withNumbers({ ...template, fields: sized }, fieldsFor(printed, tokens.map(tokenNumbers), labels));
}

/** The parts of a card's header Atlas offers that this Book has no line for: they would ask to be filled in. */
const UNPRINTED = ['level', 'type', 'description'] as const;

/** A line the Book does not print in a statblock is no gap to be filled in: it is drawn where the statblock has it. A token's number left open asks for itself. */
function asPrinted(blocks: readonly TemplateBlock[]): TemplateBlock[] {
  return blocks.map((block, at): TemplateBlock => {
    if (block.id === TOKEN_LINE) return block;
    // A heading stands where the statblock has what follows it: other statblocks of the kind print headings of their own.
    const under = block.type === 'heading' ? blocks.slice(at + 1).map(boundField).find((field) => field !== undefined) : undefined;
    if (under !== undefined) return { ...block, showWhen: { field: under, is: 'present' } };
    if (block.type === 'section' || block.type === 'row' || block.type === 'tabs') return { ...block, blocks: asPrinted(block.blocks) };
    const field = block.type === 'title' || block.type === 'image' ? undefined : boundField(block);
    return field === undefined || block.showWhen ? block : { ...block, showWhen: { field, is: 'present' } };
  });
}

/** A template as its file holds it: with the parts of the header Atlas is not to offer. */
export type AtlasFile = StatblockTemplate & Readonly<Record<string, unknown>> & { readonly header: { readonly hidden: readonly string[] } };

/** The template as a file with `hidden` parts of the header; a printed table has its rows and columns, and none are added to it. */
function asFile(template: StatblockTemplate, hidden: readonly string[], blocks: readonly TemplateBlock[]): AtlasFile {
  const fields = template.fields.map((field) => (field.type === 'scores' ? { ...field, addRows: false, addColumns: false } : field));
  return { ...template, header: { hidden }, fields, layout: { ...template.layout, blocks: asPrinted(blocks) } };
}

/** The template as its file holds it, for Atlas to draw. */
export function asAtlasFile(template: StatblockTemplate): AtlasFile {
  return asFile(template, printsRole(template, 'hit-points') ? UNPRINTED : [...UNPRINTED, 'hp'], template.layout.blocks);
}

/** The template as the strip has Atlas draw it: the token's numbers stand above the sheet, each beside its print, so the sheet leaves them out. */
export function asSheetFile(template: StatblockTemplate): Readonly<Record<string, unknown>> {
  return asFile(template, [...UNPRINTED, 'hp'], template.layout.blocks.filter((block) => block.id !== TOKEN_LINE));
}

/** The statblocks of this template have a number for the role. */
export const printsRole = (template: Pick<StatblockTemplate, 'fields'>, role: NumberedRole): boolean => template.fields.some((field) => field.key === TOKEN_FIELDS.find((each) => each.role === role)?.key);

const isToken = ([key]: readonly [string, FieldValue]): boolean => roleOfKey(key) !== null;

/** The values without the token's numbers, as the sheet under them takes them; `tokenPart` the numbers alone. */
export const sheetPart = (fields: Readonly<Record<string, FieldValue>>): Readonly<Record<string, FieldValue>> => Object.fromEntries(Object.entries(fields).filter((entry) => !isToken(entry)));
export const tokenPart = (fields: Readonly<Record<string, FieldValue>>): Readonly<Record<string, FieldValue>> => Object.fromEntries(Object.entries(fields).filter(isToken));
