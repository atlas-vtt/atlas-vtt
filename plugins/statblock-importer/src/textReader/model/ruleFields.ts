import type { FieldKey } from '../../atlasModel/statblocks/model/templateTypes';
import { isExpressionError } from '../../atlasModel/statblocks/expressions/errors';
import { parsePatternCached } from '../../atlasModel/statblocks/expressions/patternParse';
import type { PatternNode } from '../../atlasModel/statblocks/expressions/patternTypes';
import type { LabelRule, SlotRule } from './bookMapping';

/**
 * The fields a rule fills: its field, and those its pattern captures (exactly: `{hp}` or `{hp|…}`, never `{hp_formula}`), but
 * those it drops; and a slot's tail, which only a slot line read without a pattern splits off (`fillSlots`).
 */
export function filledBy(rule: LabelRule | SlotRule): ReadonlySet<FieldKey> {
  const keys = new Set<FieldKey>(rule.field ? [rule.field] : []);
  if ('tail' in rule && rule.tail && !rule.reader) keys.add(rule.tail.field);
  const ast = rule.reader ? parsePatternCached(rule.reader) : null;
  const walk = (nodes: readonly PatternNode[]): void => nodes.forEach((node) => {
    if (node.kind === 'refs') for (const ref of node.refs) keys.add(ref.split('.')[0] ?? ref);
    else if (node.kind === 'optional') walk(node.nodes);
  });
  if (ast && !isExpressionError(ast)) walk(ast.nodes);
  for (const key of rule.drop ?? []) keys.delete(key);
  return keys;
}
