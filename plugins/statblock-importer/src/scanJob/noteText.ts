import { parseYaml, stringifyYaml } from 'obsidian';
import { isReservedKey } from '../atlasModel/statblocks/model/reservedKeys';
import type { FieldValue } from '../atlasModel/statblocks/model/templateTypes';
import { isEmptyValue } from '../atlasModel/statblocks/values/emptyValue';
import { toFieldValue } from '../atlasModel/statblocks/values/fieldValueOf';
import { asMarkdown, asPrinted } from './bookText';
import type { StatblockFields } from './scanJobTypes';

/**
 * A statblock note as Atlas reads it: flat frontmatter with the statblock marker, the template's
 * id, the name, the picture and then the values under their keys, and an empty body. Empty values
 * are left out, so their fields prompt in Atlas; a list keeps its places (a score that was not read
 * stays empty).
 */

export const STATBLOCK_KEY = 'statblock';
export const TEMPLATE_KEY = 'atlas-template';
/** Atlas shows the vault file this key names as the statblock's portrait and token art. */
export const IMAGE_KEY = 'image';

/** A note's properties without its picture, as a save writes them: what saves compare, key by key, with what a note holds. */
export type NoteProperties = Readonly<Record<string, FieldValue>>;

/** A list without the items that say nothing, unless its places carry meaning (numbers by slot, one of them unread). */
function tidied(value: FieldValue): FieldValue {
  if (!Array.isArray(value) || value.some((item) => typeof item === 'number' || item === null)) return value;
  return value.filter((item) => !isEmptyValue(item));
}

/** The name in Markdown, as Atlas's sheet draws it: as the values write it, where it is the one they have. */
function writtenName(fields: StatblockFields, name: string): string {
  const own = typeof fields.name === 'string' ? fields.name.trim() : '';
  return asPrinted(own) === name ? own : asMarkdown(name);
}

/** The note's properties, in the order they are written; `image` is a vault path, as Atlas writes it. */
export function noteProperties(fields: StatblockFields, name: string, templateId: string, image: string | null = null): Record<string, FieldValue> {
  const properties: Record<string, FieldValue> = { [STATBLOCK_KEY]: true, [TEMPLATE_KEY]: templateId, name: writtenName(fields, name) };
  if (image) properties[IMAGE_KEY] = image;
  for (const [key, value] of Object.entries(fields)) {
    if (key === 'name' || (image && key === IMAGE_KEY) || isReservedKey(key) || isEmptyValue(value)) continue;
    properties[key] = tidied(value);
  }
  return properties;
}

export function noteText(fields: StatblockFields, name: string, templateId: string, image: string | null = null): string {
  return `---\n${stringifyYaml(noteProperties(fields, name, templateId, image))}---\n`;
}

/** The properties a save writes into a note of these values, without the picture. */
export function baseProperties(fields: StatblockFields, name: string, templateId: string): NoteProperties {
  return Object.fromEntries(Object.entries(noteProperties(fields, name, templateId)).filter(([key]) => key !== IMAGE_KEY));
}

const PROPERTIES = /^---\r?\n(?:([\s\S]*?)\r?\n)?---(?:\r?\n|$)/;

/** A note's frontmatter as its YAML holds it; `null` where it has none or it cannot be read. */
export function noteFrontmatter(text: string): Readonly<Record<string, unknown>> | null {
  const match = PROPERTIES.exec(text);
  if (!match) return null;
  let properties: unknown;
  try {
    properties = parseYaml(match[1] ?? '');
  } catch {
    return null;
  }
  if (properties === null || properties === undefined) return {};
  return typeof properties === 'object' && !Array.isArray(properties) ? (properties as Record<string, unknown>) : null;
}

/** Frontmatter as a save would have written it: values no field holds and empty ones left out, lists tidied, the picture apart. */
export function tidyProperties(frontmatter: Readonly<Record<string, unknown>>): NoteProperties {
  const properties: Record<string, FieldValue> = {};
  for (const [key, raw] of Object.entries(frontmatter)) {
    const value = toFieldValue(raw);
    if (key === IMAGE_KEY || value === undefined || isEmptyValue(value)) continue;
    properties[key] = tidied(value);
  }
  return properties;
}

/** The picture frontmatter names, as text to compare with the one a save set: `null` where it names none; a value that is no text by its YAML. */
export function frontmatterImage(frontmatter: Readonly<Record<string, unknown>>): string | null {
  const image = frontmatter[IMAGE_KEY];
  if (image === null || image === undefined || image === '') return null;
  return typeof image === 'string' ? image : stringifyYaml(image).trim();
}

/** The picture a note's properties name; `null` where it names none or they cannot be read. */
export function noteImage(text: string): string | null {
  const frontmatter = noteFrontmatter(text);
  return frontmatter ? frontmatterImage(frontmatter) : null;
}
