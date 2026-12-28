import { flattenReadingOrder } from '../../statblocks/model/treeQueries';
import type { StatblockTemplate, TemplateField } from '../../statblocks/model/templateTypes';

/** A list of abilities a character's statblock shows. */
export interface AbilityList {
  readonly field: TemplateField;
  /** Its tab's heading, else its own, else its property's label. */
  readonly name: string;
}

/** The ability lists a template shows, each once, in reading order. */
export function abilityLists(template: StatblockTemplate): AbilityList[] {
  const lists = new Map<string, AbilityList>();
  for (const block of flattenReadingOrder(template.layout.blocks)) {
    const only = block.type === 'section' && block.blocks.length === 1 ? block.blocks[0] : undefined;
    const list = block.type === 'entries' ? block : only?.type === 'entries' ? only : null;
    const field = list === null || lists.has(list.field) ? undefined : template.fields.find(({ key }) => key === list.field);
    if (list === null || field?.type !== 'entries') continue;
    const heading = block.type === 'section' ? block.heading?.trim() : undefined;
    lists.set(list.field, { field, name: heading || list.heading?.trim() || field.label });
  }
  return [...lists.values()];
}
