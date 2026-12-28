import type { FieldValue } from '../model/templateTypes';
import { lookup } from './frontmatterModel';
import { deepEqual, isFieldMap } from './listIdentity';
import type { FieldPath } from './patchTypes';
import { isFlowCollection, nodeAt, readFrontmatterDoc } from './yamlDocument';
import { appendPair, insertItem, removeEntry, replaceValue, spliceText, type SpliceContext, type TextEdit } from './yamlSplice';

/**
 * A list or map written again as the steps that lead from what it holds to what it is to hold, so
 * the lines of everything in it that stays keep their comments, quotes and order.
 */
type Step =
  | { readonly kind: 'set'; readonly path: FieldPath; readonly value: FieldValue }
  | { readonly kind: 'delete'; readonly path: FieldPath }
  | { readonly kind: 'insert'; readonly list: FieldPath; readonly index: number; readonly value: FieldValue };

/** The steps from `held` to `next`, both at `path`; one that sets it whole where nothing of it stays. */
function stepsTo(path: FieldPath, held: FieldValue | undefined, next: FieldValue): Step[] {
  if (deepEqual(held, next)) return [];
  if (Array.isArray(held) && Array.isArray(next) && held.length > 0 && next.length > 0) return listSteps(path, held, next);
  if (isFieldMap(held) && isFieldMap(next) && Object.keys(next).some((key) => Object.hasOwn(held, key))) {
    return [
      ...Object.keys(held).filter((key) => !Object.hasOwn(next, key)).map((key): Step => ({ kind: 'delete', path: [...path, key] })),
      ...Object.entries(next).flatMap(([key, value]) => stepsTo([...path, key], Object.hasOwn(held, key) ? held[key] : undefined, value)),
    ];
  }
  return [{ kind: 'set', path, value: next }];
}

function listSteps(path: FieldPath, held: readonly FieldValue[], next: readonly FieldValue[]): Step[] {
  const isPlain = (value: FieldValue | undefined): boolean => value === null || typeof value !== 'object';
  // A row of plain values that all change ("[18, 8, 15]") is another row
  if (held.every((value, index) => isPlain(value) && !deepEqual(value, next[index]))) return [{ kind: 'set', path, value: [...next] }];
  if (held.length === next.length) return next.flatMap((value, index) => stepsTo([...path, index], held[index], value));
  const shorter = Math.min(held.length, next.length);
  let before = 0;
  while (before < shorter && deepEqual(held[before], next[before])) before += 1;
  let behind = 0;
  while (behind < shorter - before && deepEqual(held[held.length - 1 - behind], next[next.length - 1 - behind])) behind += 1;
  if (before + behind < shorter) return [{ kind: 'set', path, value: [...next] }];
  if (next.length > held.length) return next.slice(before, next.length - behind).map((value, at): Step => ({ kind: 'insert', list: path, index: before + at, value }));
  // From the last to the first, so every index still names its item
  return held.slice(before, held.length - behind).map((_, at): Step => ({ kind: 'delete', path: [...path, before + at] })).reverse();
}

/** The text with the value at `path` led to `next` step by step; null where it is one step anyway, or a step cannot be made in place. */
export function fineSet(ctx: SpliceContext, path: FieldPath, next: FieldValue): string | null {
  const held = lookup(ctx.doc.model, path);
  const steps = held.kind === 'value' ? stepsTo(path, held.value, next) : [];
  const [only] = steps;
  if (only === undefined || (steps.length === 1 && only.kind === 'set' && only.path.length === path.length)) return null;
  let { doc } = ctx;
  for (const step of steps) {
    if (isTaken(doc.model, step)) continue;
    const at = { ...ctx, doc };
    const edit = editOf(at, step) ?? flowEditOf(at, step, path, next);
    const read = edit === null ? null : readFrontmatterDoc(spliceText(doc.text, edit));
    if (read === null) return null;
    doc = read;
  }
  return doc.text;
}

/** Whether a step's end is reached already: a flow collection around it was written with it. */
function isTaken(model: SpliceContext['doc']['model'], step: Step): boolean {
  if (step.kind === 'insert') return false;
  const found = lookup(model, step.path);
  return step.kind === 'delete' ? found.kind === 'absent' && typeof step.path[step.path.length - 1] === 'string' : found.kind === 'value' && deepEqual(found.value, step.value);
}

function editOf(ctx: SpliceContext, step: Step): TextEdit | null {
  if (step.kind === 'insert') return insertItem(ctx, step.list, step.index, step.value);
  if (step.kind === 'delete') return removeEntry(ctx, step.path);
  const leaf = step.path[step.path.length - 1];
  return replaceValue(ctx, step.path, step.value) ?? (typeof leaf === 'string' ? appendPair(ctx, step.path.slice(0, -1), leaf, step.value) : null);
}

/** The flow map a key comes to or goes from, written whole as `next` (the value at `root`) has it. */
function flowEditOf(ctx: SpliceContext, step: Step, root: FieldPath, next: FieldValue): TextEdit | null {
  if (step.kind === 'insert' || step.path.length <= root.length) return null;
  const parent = step.path.slice(0, -1);
  const wanted = isFieldMap(next) || Array.isArray(next) ? lookup({ next }, ['next', ...parent.slice(root.length)]) : null;
  return wanted?.kind === 'value' && isFieldMap(wanted.value) && isFlowCollection(nodeAt(ctx.doc, parent)) ? replaceValue(ctx, parent, wanted.value) : null;
}
