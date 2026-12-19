import { labelFromKey } from '../atlasModel/statblocks/model/fieldKeys';
import type { ScoresBlock, TemplateField } from '../atlasModel/statblocks/model/templateTypes';
import { flattenReadingOrder } from '../atlasModel/statblocks/model/treeQueries';
import { allBuiltInTemplates } from '../atlasModel/statblocks/library/builtInTemplates';

/**
 * What Atlas's built-in templates say about scores: the slots a field of scores has by convention,
 * how its table is drawn, and the full name of a score from its short label. Read from the templates, so the importer
 * names scores as Atlas does and keeps no list of its own.
 */

function scoreFields(): TemplateField[] {
  return allBuiltInTemplates().flatMap((builtIn) => builtIn.template.fields.filter((field) => field.type === 'scores' && field.slots !== undefined));
}

/** The slots a built-in template gives a field of scores with this key and this many values, if one does. */
export function conventionalSlots(key: string, count: number): Pick<TemplateField, 'slots' | 'slotKeys'> | null {
  const field = scoreFields().find((candidate) => candidate.key === key && candidate.slots?.length === count);
  if (!field?.slots) return null;
  return { slots: [...field.slots], ...(field.slotKeys ? { slotKeys: [...field.slotKeys] } : {}) };
}

/**
 * How a built-in template draws a field of scores with this key and this many slots, without the
 * block's id: of the built-ins that have such a field, the one whose table shows the most worked-out
 * columns (a modifier, a save), so a template made for a book shows what the book's table shows.
 */
export function conventionalScoresBlock(key: string, count: number): Omit<ScoresBlock, 'id'> | null {
  let best: ScoresBlock | null = null;
  for (const { template } of allBuiltInTemplates()) {
    if (!template.fields.some((field) => field.key === key && field.type === 'scores' && field.slots?.length === count)) continue;
    for (const block of flattenReadingOrder(template.layout.blocks)) {
      if (block.type === 'scores' && block.field === key && (!best || (block.columns?.length ?? 0) > (best.columns?.length ?? 0))) best = block;
    }
  }
  if (!best) return null;
  const { id: _id, columns, ...shape } = best;
  return { ...shape, ...(columns ? { columns: columns.map((column) => ({ ...column })) } : {}) };
}

/** "CHA" → "Charisma": a score's name from its short label, where a built-in template spells it out. */
export function scoreName(label: string): string | null {
  const wanted = label.toLowerCase();
  for (const field of scoreFields()) {
    const at = field.slots?.findIndex((slot) => slot.toLowerCase() === wanted) ?? -1;
    const key = at >= 0 ? field.slotKeys?.[at] : undefined;
    if (key) return labelFromKey(key);
  }
  return null;
}
