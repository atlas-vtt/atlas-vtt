import { isContainerBlock, type FieldValue, type StatblockTemplate, type TemplateBlock } from '../atlasModel/statblocks/model/templateTypes';
import { newBlockId, type RandomSource } from '../atlasModel/statblocks/model/templateIds';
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

/** `blocks` down to those `keep` is true of; a row or section stays with what is left in it. */
function only(blocks: readonly TemplateBlock[], keep: (block: TemplateBlock) => boolean): TemplateBlock[] {
  return blocks.flatMap((block): TemplateBlock[] => {
    if (!isContainerBlock(block)) return keep(block) ? [block] : [];
    const inner = only(block.blocks, keep);
    return inner.length > 0 ? [{ ...block, blocks: inner }] : [];
  });
}

const shows = (keys: ReadonlySet<string>) => (block: TemplateBlock): boolean => fieldsShownBy(block).some((key) => keys.has(key));

/** The block and those in it under the ids they have, but for one `taken` in the template it goes into. */
function withFreeIds(block: TemplateBlock, taken: Set<string>, random: RandomSource): TemplateBlock {
  const id = taken.has(block.id) ? newBlockId(taken, random) : block.id;
  taken.add(id);
  return isContainerBlock(block) ? { ...block, id, blocks: block.blocks.map((each) => withFreeIds(each, taken, random)) } : { ...block, id };
}

/** The block drawn only on a statblock that has one of `keys` it shows; of a row or section, each block in it by itself. */
function whereHeld(block: TemplateBlock, keys: ReadonlySet<string>): TemplateBlock {
  if (isContainerBlock(block)) return { ...block, blocks: block.blocks.map((each) => whereHeld(each, keys)) };
  const own = fieldsShownBy(block).find((key) => keys.has(key));
  return own === undefined ? block : { ...block, showWhen: { field: own, is: 'present' } };
}

/**
 * `now` with the blocks of `before` that show one of `keys`, each behind the one it stood behind there, in the row or
 * section it stood in where that is there still, and drawn only on a statblock that has it.
 */
export function grafted(now: readonly TemplateBlock[], before: readonly TemplateBlock[], keys: ReadonlySet<string>, random: RandomSource, taken: Set<string> = collectBlockIds(now)): TemplateBlock[] {
  const blocks = [...now];
  let behind = blocks.length - 1;
  for (const block of before) {
    const own = keysIn(block);
    const at = blocks.findIndex((each) => keysIn(each).some((key) => own.includes(key)));
    if (at >= 0) behind = at;
    const there = blocks[at];
    if (!own.some((key) => keys.has(key))) continue;
    if (there && isContainerBlock(there) && isContainerBlock(block)) blocks[at] = { ...there, blocks: grafted(there.blocks, block.blocks, keys, random, taken) };
    else blocks.splice(++behind, 0, ...only([block], shows(keys)).map((each) => whereHeld(withFreeIds(each, taken, random), keys)));
  }
  return blocks;
}

/** `made` with what of `keys` only `before` shows. Entries stay entries, which hold plain lines too. */
function withBlocksOf(made: StatblockTemplate, before: StatblockTemplate, keys: ReadonlySet<string>, random: RandomSource): StatblockTemplate {
  const types = new Map(made.fields.map((field) => [field.key, field.type]));
  const lacks = before.fields.filter(({ key, type }) => keys.has(key) && (!types.has(key) || (type === 'entries' && types.get(key) !== type)));
  if (lacks.length === 0) return made;
  const lost = new Set(lacks.map((field) => field.key));
  const now = only(made.layout.blocks, (block) => !shows(lost)(block));
  return { ...made, fields: [...made.fields.filter((field) => !lost.has(field.key)), ...lacks], layout: { ...made.layout, blocks: grafted(now, before.layout.blocks, lost, random) } };
}

export function showingHeld(made: readonly StatblockTemplate[], before: readonly StatblockTemplate[], held: readonly HeldFor[], random: RandomSource = Math.random): StatblockTemplate[] {
  const keysOf = (id: string): Set<string> => new Set(held.flatMap(({ templateId, fields }) => (templateId === id ? Object.keys(fields) : [])));
  const known = new Set(made.map((template) => template.id));
  const grown = made.map((template) => {
    // A statblock that is of another kind now brings along the lines of the one it was of.
    const earlier = [...before].sort((a, b) => Number(b.id === template.id) - Number(a.id === template.id));
    return earlier.reduce((now, each) => withBlocksOf(now, each, keysOf(template.id), random), template);
  });
  return [...grown, ...before.filter(({ id }) => !known.has(id) && keysOf(id).size > 0)];
}
