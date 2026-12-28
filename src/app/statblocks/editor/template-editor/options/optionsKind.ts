/**
 * Which Options a selected block has: a Value's, an Abilities list's, a Table's, a Metric's, a Counters tile's,
 * the header line's values, or, where online play runs, only what players see of it (a Text's, a Section's); none
 * for the rest. Pure.
 */

import { tileKind } from '../../../model/templateGrid';
import { findBlock } from '../../../model/treeQueries';
import type { StatblockTemplate } from '../../../model/templateTypes';

export type OptionsKind = 'value' | 'abilities' | 'table' | 'line' | 'metric' | 'counters' | 'players';

export function optionsKindOf(template: StatblockTemplate, blockId: string, online = false): OptionsKind | null {
  const block = findBlock(template.layout.blocks, blockId)?.block;
  if (!block) return null;
  if (block.type === 'line') return 'line';
  const kind = tileKind(block);
  if (online && (kind === 'text' || block.type === 'section' || (block.type === 'tabs' && kind === 'other'))) return 'players';
  return kind === 'value' || kind === 'abilities' || kind === 'table' || kind === 'metric' || kind === 'counters' ? kind : null;
}
