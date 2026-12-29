import type { FieldValue, StatblockTemplate, TemplateBlock } from '../atlasModel/statblocks/model/templateTypes';
import { blockIdSource, type RandomSource } from '../atlasModel/statblocks/model/templateIds';
import { collectBlockIds, fieldsShownBy, flattenReadingOrder } from '../atlasModel/statblocks/model/treeQueries';

/**
 * A Book read again with more of its statblocks may set out a kind otherwise: a label that was a line of its own goes into
 * a list. Notes written before, and values the user typed, still hold it under its key. The templates of the new reading
 * so keep a field and a block for every key held, where the earlier ones had it, drawn only on a statblock that has it; a
 * template something is still written for, and no kind is read into any more, stays whole. Pure.
 */

/** Values written for a template: a note's, or a statblock's of the draft. */
export interface HeldFor {
  readonly templateId: string;
  readonly fields: Readonly<Record<string, FieldValue>>;
}

const keysIn = (block: TemplateBlock): readonly string[] => flattenReadingOrder([block]).flatMap((each) => fieldsShownBy(each));

/** `template` without the fields of `keys` and their blocks. */
const without = (template: StatblockTemplate, keys: ReadonlySet<string>): StatblockTemplate => ({
  ...template,
  fields: template.fields.filter((field) => !keys.has(field.key)),
  layout: { ...template.layout, blocks: template.layout.blocks.filter((block) => !keysIn(block).some((key) => keys.has(key))) },
});

/** `made` with what of `keys` only `before` shows, each block behind the one it stood behind there. Entries stay entries, which hold plain lines too. */
function withBlocksOf(made: StatblockTemplate, before: StatblockTemplate, keys: ReadonlySet<string>, random: RandomSource): StatblockTemplate {
  const types = new Map(made.fields.map((field) => [field.key, field.type]));
  const lacks = before.fields.filter(({ key, type }) => keys.has(key) && (!types.has(key) || (type === 'entries' && types.get(key) !== type)));
  if (lacks.length === 0) return made;
  const lost = new Set(lacks.map((field) => field.key));
  const now = without(made, lost);
  const nextId = blockIdSource(collectBlockIds(now.layout.blocks), random);
  const blocks = [...now.layout.blocks];
  let behind = blocks.length - 1;
  for (const block of before.layout.blocks) {
    const own = keysIn(block);
    const [first] = own.filter((key) => lost.has(key));
    const at = blocks.findIndex((each) => keysIn(each).some((key) => own.includes(key)));
    if (first === undefined) {
      if (at >= 0) behind = at;
      continue;
    }
    behind += 1;
    blocks.splice(behind, 0, { ...block, id: nextId(), showWhen: { field: first, is: 'present' } });
  }
  return { ...now, fields: [...now.fields, ...lacks], layout: { ...now.layout, blocks } };
}

export function showingHeld(made: readonly StatblockTemplate[], before: readonly StatblockTemplate[], held: readonly HeldFor[], random: RandomSource = Math.random): StatblockTemplate[] {
  const keysOf = (id: string): Set<string> => new Set(held.flatMap(({ templateId, fields }) => (templateId === id ? Object.keys(fields) : [])));
  const known = new Set(made.map((template) => template.id));
  const grown = made.map((template) => {
    const earlier = before.find(({ id }) => id === template.id);
    return earlier ? withBlocksOf(template, earlier, keysOf(template.id), random) : template;
  });
  return [...grown, ...before.filter(({ id }) => !known.has(id) && keysOf(id).size > 0)];
}
