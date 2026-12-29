import type { FieldValue, StatblockTemplate, TemplateBlock } from '../atlasModel/statblocks/model/templateTypes';

/**
 * A table of modifiers ("STR +4") under the names of scores: Atlas takes a bare 4 there for a score and works a modifier
 * of its own out of it, so its numbers are written with their sign, which says they are modifiers already. Pure.
 */

const signed = (value: FieldValue): FieldValue => (typeof value === 'number' ? `${value < 0 ? '' : '+'}${value}` : value);

/** The keys of the template's tables whose numbers the Book prints with a plus. */
function signedTables(blocks: readonly TemplateBlock[]): string[] {
  return blocks.flatMap((block) => (block.type === 'scores' && block.display === 'signed' ? [block.field] : []));
}

export function withSigns(fields: Readonly<Record<string, FieldValue>>, template: StatblockTemplate): Readonly<Record<string, FieldValue>> {
  const tables = signedTables(template.layout.blocks).filter((key) => Array.isArray(fields[key]));
  if (tables.length === 0) return fields;
  return { ...fields, ...Object.fromEntries(tables.map((key) => [key, (fields[key] as FieldValue[]).map(signed)])) };
}
