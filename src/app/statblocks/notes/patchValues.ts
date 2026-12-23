import { planPatch } from './frontmatterModel';
import type { NotePatch } from './patchTypes';
import type { FrontmatterModel } from './yamlDocument';

export interface PatchedValues {
  /** The values after every patch that applied; the same object when none changed anything. */
  values: FrontmatterModel;
  applied: NotePatch[];
  conflicts: NotePatch[];
}

/** The values with a patch in, the same where it changes nothing; null where it, or one of its group, does not apply. */
function patchedValues(values: FrontmatterModel, patch: NotePatch): FrontmatterModel | null {
  if (patch.op === 'all') return patch.patches.reduce<FrontmatterModel | null>((held, each) => (held === null ? null : patchedValues(held, each)), values);
  const plan = planPatch(values, patch);
  if (plan.kind === 'conflict') return null;
  return plan.kind === 'unchanged' ? values : plan.model;
}

/**
 * Applies patches to values held in memory as `applyFrontmatterPatches` applies them to a note: a
 * patch whose goal already holds counts as applied, one whose base no longer holds is a conflict and
 * the rest still apply. Pure: `values` is never changed.
 */
export function patchValues(values: FrontmatterModel, patches: readonly NotePatch[]): PatchedValues {
  let current = values;
  const applied: NotePatch[] = [];
  const conflicts: NotePatch[] = [];
  for (const patch of patches) {
    const next = patchedValues(current, patch);
    if (next === null) conflicts.push(patch);
    else {
      applied.push(patch);
      current = next;
    }
  }
  return { values: current, applied, conflicts };
}
