import { planPatch } from './frontmatterModel';
import type { NotePatch } from './patchTypes';
import type { FrontmatterModel } from './yamlDocument';

export interface PatchedValues {
  /** The values after every patch that applied; the same object when none changed anything. */
  values: FrontmatterModel;
  applied: NotePatch[];
  conflicts: NotePatch[];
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
    const plan = planPatch(current, patch);
    if (plan.kind === 'conflict') {
      conflicts.push(patch);
      continue;
    }
    applied.push(patch);
    if (plan.kind !== 'unchanged') current = plan.model;
  }
  return { values: current, applied, conflicts };
}
