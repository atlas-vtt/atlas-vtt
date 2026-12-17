/**
 * Copying blocks (Mod+C, Copy in the block toolbar's menu) and pasting them
 * after the selection, in this template or another: a paste takes new block
 * ids, the fields the blocks show come along where the template lacks them,
 * and a field the card already shows, or whose key another field holds, is
 * copied under a fresh key.
 */

import { patternRefs } from '../../expressions/patternRefs';
import { fieldsOfTheirOwn, type CopiedFields, type FieldSource } from '../../model/copiedFields';
import { fieldByKey, keyTakenBy } from '../../model/fieldKeys';
import type { BlockIdSource } from '../../model/templateIds';
import { reKeyed } from '../../model/treeOps';
import { fieldsShownBy, findBlock, flattenReadingOrder } from '../../model/treeQueries';
import type { StatblockTemplate, TemplateBlock, TemplateField } from '../../model/templateTypes';
import { inSiblingOrder } from './selection';

export interface BlockClip extends FieldSource {
  /** Top-level copied blocks, in the order they stood; children inside them. */
  blocks: readonly TemplateBlock[];
  /** The fields they show, as the template they came from defines them. */
  fields: readonly TemplateField[];
}

/** One clip per app (each window of the app shares it), so a block copied in one template pastes into another. */
const clips = new WeakMap<object, BlockClip>();

export function rememberClip(owner: object, clip: BlockClip): void {
  clips.set(owner, clip);
}

export function clipOf(owner: object): BlockClip | null {
  return clips.get(owner) ?? null;
}

/** The selected blocks, in order, with the fields they show; null for an empty selection. */
export function copyBlocks(template: StatblockTemplate, ids: readonly string[]): BlockClip | null {
  const blocks = inSiblingOrder(template.layout, ids)
    .map((id) => findBlock(template.layout.blocks, id)?.block)
    .filter((block): block is TemplateBlock => block !== undefined);
  if (blocks.length === 0) return null;
  const keys = new Set(flattenReadingOrder(blocks).flatMap((block) => fieldsShownBy(block, patternRefs)));
  const fields = [...keys]
    .map((key) => fieldByKey(template.fields, key))
    .filter((field): field is TemplateField => field !== undefined);
  const players = Object.fromEntries(Object.entries(template.players ?? {}).filter(([key]) => keys.has(key)));
  return { blocks, fields: [...new Set(fields)], players };
}

/**
 * What a paste into `template` inserts: the blocks with ids from `nextId`, the
 * clip's fields whose keys the template neither has nor had (in any case), and
 * fields of their own where the template could not take the key as it is
 * (`fieldsOfTheirOwn`). A field the template has and shows nowhere keeps its
 * own definition, and the pasted block binds it.
 */
export function pastedBlocks(clip: BlockClip, template: StatblockTemplate, nextId: BlockIdSource): CopiedFields & { blocks: TemplateBlock[] } {
  const own = fieldsOfTheirOwn(template, clip);
  const blocks = clip.blocks.map((block) => own.adopt(reKeyed(block, nextId)));
  const { fields, players } = own.added();
  return { blocks, fields: [...clip.fields.filter((field) => !keyTakenBy(template.fields, field.key)), ...fields], players };
}
