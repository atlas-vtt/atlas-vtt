import type { SchemaBlock } from './schemaTypes';

/** The kinds of statblock a book prints (its creatures, its vehicles, its hazards), told apart by the labels they share; each kind gets one template. */

/** Two statblocks are of a kind where the one with fewer labels shares this much of them. */
const ALIKE = 0.4;

const labelsOf = (block: SchemaBlock): Set<string> => new Set(block.items.filter((item) => item.kind === 'value' || (item.kind === 'heading')).map((item) => item.property));

function alike(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  const shared = [...a].filter((label) => b.has(label)).length;
  return shared < 2 ? 0 : shared / Math.min(a.size, b.size);
}

/** Groups by index into `blocks`, the largest first; one with too few labels to tell joins the group it is most like. */
export function kindsOf(blocks: readonly SchemaBlock[]): number[][] {
  const labels = blocks.map(labelsOf);
  const kind = blocks.map((_, at) => at);
  const join = (from: number, to: number): void => kind.forEach((own, at) => {
    if (own === from) kind[at] = to;
  });
  labels.forEach((own, at) => labels.slice(0, at).forEach((other, before) => {
    if (alike(own, other) >= ALIKE) join(kind[at] ?? at, kind[before] ?? before);
  }));
  const groups = (): number[][] => [...new Set(kind)].map((id) => kind.flatMap((own, at) => (own === id ? [at] : []))).sort((a, b) => b.length - a.length || (a[0] ?? 0) - (b[0] ?? 0));
  const [largest] = groups();
  labels.forEach((own, at) => {
    if (own.size >= 3 || !largest || largest.includes(at)) return;
    const shared = (group: readonly number[]): number => group.reduce((sum, other) => sum + (other === at ? 0 : [...own].filter((label) => labels[other]?.has(label)).length), 0) / group.length;
    const best = groups().filter((group) => !(group.length === 1 && group[0] === at)).sort((a, b) => shared(b) - shared(a))[0];
    if (best?.[0] !== undefined) join(kind[at] ?? at, kind[best[0]] ?? 0);
  });
  return groups();
}
