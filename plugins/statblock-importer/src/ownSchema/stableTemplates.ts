import { newTemplateId, type RandomSource } from '../atlasModel/statblocks/model/templateIds';
import type { StatblockTemplate } from '../atlasModel/statblocks/model/templateTypes';

/**
 * One kind keeps one template: its id is what notes name, so a reading that finds more statblocks, or learnt a
 * correction, hands the kind the id it had, whatever order its kinds come in now.
 */

/** Two templates are of one kind where the one with fewer fields shares this much of them. */
const SAME_KIND = 0.5;

/** The same draws every time, so a reading that changes nothing makes the same blocks. */
export function steadyRandom(): RandomSource {
  let state = 0x2545f491;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

const keysOf = (template: StatblockTemplate): string[] => template.fields.map((field) => field.key).filter((key) => key !== 'name' && key !== 'image');

/** The templates with the ids they are to go by: that of the `kept` one sharing the most fields, each once, else a new one. */
export function withStableIds(name: string, templates: readonly StatblockTemplate[], kept: readonly StatblockTemplate[], random: RandomSource = Math.random): StatblockTemplate[] {
  const pairs = templates.flatMap((template, at) => kept.map((before) => {
    const [now, was] = [keysOf(template), new Set(keysOf(before))];
    const shared = now.filter((key) => was.has(key)).length;
    return { at, before, shared, alike: shared >= SAME_KIND * Math.min(now.length, was.size) };
  })).filter((pair) => pair.alike && pair.shared > 0).sort((a, b) => b.shared - a.shared || a.at - b.at);
  const ids = new Map<number, string>();
  for (const { at, before } of pairs) if (!ids.has(at) && ![...ids.values()].includes(before.id)) ids.set(at, before.id);
  return templates.map((template, at) => ({ ...template, id: ids.get(at) ?? newTemplateId(name, random) }));
}
