import type { SchemaBlock } from './schemaTypes';

/** The kinds of statblock a book prints (its creatures, its vehicles, its hazards), told apart by the labels they share; each kind gets one template. */

/** Two statblocks are of a kind where the one with fewer labels shares this much of them. */
const ALIKE = 0.4;
/** With fewer labels than this a statblock cannot tell its kind by itself. */
const TELLING = 3;

type Labels = ReadonlySet<string>;

const labelsOf = (block: SchemaBlock): Labels => new Set(block.items.filter((item) => item.kind === 'value' || item.kind === 'heading').map((item) => item.property));

const sharedBy = (a: Labels, b: Labels): number => [...a].filter((label) => b.has(label)).length;

function alike(a: Labels, b: Labels): boolean {
  const shared = sharedBy(a, b);
  return shared >= 2 && shared >= ALIKE * Math.min(a.size, b.size);
}

/** Statblocks linked by likeness, directly or through others. */
function linked(labels: readonly Labels[]): number[][] {
  const left = new Set(labels.keys());
  const groups: number[][] = [];
  for (const start of labels.keys()) {
    if (!left.delete(start)) continue;
    const group = [start];
    for (const at of group) for (const other of [...left]) if (alike(labels[at] ?? new Set(), labels[other] ?? new Set())) {
      left.delete(other);
      group.push(other);
    }
    groups.push(group.sort((a, b) => a - b));
  }
  return groups;
}

/** Groups by index into `blocks`, the largest first; a statblock with too few labels to tell joins the group it shares most with. Nothing depends on the order the statblocks come in. */
export function kindsOf(blocks: readonly SchemaBlock[]): number[][] {
  const labels = blocks.map(labelsOf);
  const said = (group: readonly number[]): string => [...new Set(group.flatMap((at) => [...(labels[at] ?? [])]))].sort().join('\n');
  const inOrder = (groups: readonly number[][]): number[][] => [...groups].sort((a, b) => b.length - a.length || (said(a) < said(b) ? -1 : 1));
  const groups = inOrder(linked(labels));
  const untelling = groups.slice(1).filter((group) => group.length === 1 && (labels[group[0] ?? 0]?.size ?? 0) < TELLING);
  const kinds = groups.filter((group) => !untelling.includes(group));
  const joined = kinds.map((group) => [...group]);
  for (const [at] of untelling) {
    const own = labels[at ?? 0] ?? new Set<string>();
    const shares = kinds.map((group) => group.reduce((sum, other) => sum + sharedBy(own, labels[other] ?? new Set()), 0) / group.length);
    joined[shares.indexOf(Math.max(...shares))]?.push(at ?? 0);
  }
  return inOrder(joined.map((group) => group.sort((a, b) => a - b)));
}
