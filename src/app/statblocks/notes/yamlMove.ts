import type { PatchPlan } from './frontmatterModel';
import type { FieldKey } from '../model/templateTypes';
import { entryAt, entryOf, isBlockCollection, isFlowCollection, nodeAt, readFrontmatterDoc, type Entry, type FrontmatterDoc } from './yamlDocument';
import { columnOf, leadingBreak, lineEnd, lineStart, onlySpacesBefore, renameKey, spliceText, type SpliceContext } from './yamlSplice';
import { renderKey } from './yamlValueText';

/**
 * An item of a block list moved as the lines it stands in, never written again from its values:
 * its comments, quotes and line breaks go with it, set to the column of the list it comes to.
 */

type MovePlan = Extract<PatchPlan, { kind: 'move' }>;

/** The text with the item's lines at their new place; null where a list is written in flow style, or its lines cannot be told apart. */
export function moveItemLines(ctx: SpliceContext, plan: MovePlan): string | null {
  const { text } = ctx.doc;
  const list = nodeAt(ctx.doc, [plan.list]);
  const item = entryAt(ctx.doc, [plan.list, plan.from]);
  if (!isBlockCollection(list) || item === null || item.slot === null || !onlySpacesBefore(text, item.start)) return null;
  const own = ownLines(text, item);
  const cut = text.slice(own.from, own.to);
  const left = readFrontmatterDoc(list.items.length === 1 ? emptied(ctx, plan.list, own) : text.slice(0, own.from) + text.slice(own.to));
  if (left === null) return null;
  const put = withLines({ ...ctx, doc: left }, plan.into, plan.to, cut.endsWith('\n') ? cut : cut + ctx.eol, columnOf(text, item.start));
  return put === null ? null : renamedIn(ctx, put, plan);
}

/**
 * The lines an item stands in, its comments with it: those right above it at its own column, and
 * those right below it that stand deeper than its dash.
 */
function ownLines(text: string, item: Entry): { readonly from: number; readonly to: number } {
  const column = columnOf(text, item.start);
  let from = lineStart(text, item.start);
  while (from > 0 && commentColumn(text, lineStart(text, from - 1)) === column) from = lineStart(text, from - 1);
  let to = lineEnd(text, item.end);
  while (to < text.length && (commentColumn(text, to) ?? -1) > column) to = lineEnd(text, to + 1);
  return { from, to };
}

/** The column of the comment that is all of the line at `start`; null for any other line. */
function commentColumn(text: string, start: number): number | null {
  const found = /^ *(?=#)/.exec(text.slice(start, lineEnd(text, start + 1)));
  return found === null ? null : found[0].length;
}

/** The text with a list's last item taken out: `key: []`, what else stands on the key's line kept. */
function emptied(ctx: SpliceContext, list: FieldKey, own: { readonly from: number; readonly to: number }): string {
  const { text } = ctx.doc;
  const slot = entryAt(ctx.doc, [list])?.slot ?? own.from;
  return `${text.slice(0, slot)} []${text.slice(slot, own.from)}${text.slice(own.to)}`;
}

/** The text with an item's `lines`, taken from `column`, at `index` of a list that is there, empty or missing; null for one in flow style. */
function withLines(ctx: SpliceContext, list: FieldKey, index: number, lines: string, column: number): string | null {
  const { doc } = ctx;
  const { text } = doc;
  const held = entryAt(doc, [list]);
  const root = doc.root === null ? null : entryOf(doc.root, 0);
  const under = (root === null ? 0 : columnOf(text, root.start)) + (ctx.style.indentSeq ? ctx.style.indent : 0);
  if (held === null) {
    const key = renderKey(list);
    const indent = ' '.repeat(root === null ? 0 : columnOf(text, root.start));
    return key === null ? null : `${text.slice(0, doc.appendAt)}${leadingBreak(ctx, doc.appendAt)}${indent}${key}:${ctx.eol}${shifted(lines, under - column)}${text.slice(doc.appendAt)}`;
  }
  const { value, slot } = held;
  if (slot === null) return null;
  if (isBlockCollection(value)) {
    const first = entryOf(value, 0);
    const last = index >= value.items.length;
    const neighbour = entryOf(value, last ? value.items.length - 1 : index);
    if (first === null || neighbour === null || !onlySpacesBefore(text, neighbour.start)) return null;
    const own = ownLines(text, neighbour);
    return inserted(ctx, text, last ? own.to : own.from, shifted(lines, columnOf(text, first.start) - column));
  }
  if (isFlowCollection(value) && value.items.length > 0) return null;
  // An empty list: its `[]` goes, a comment beside it stays
  const nothing = /^\s*?(?:\[ *\]|~|null)/i.exec(text.slice(slot, lineEnd(text, slot + 1)))?.[0] ?? '';
  const rest = text.slice(0, slot) + text.slice(slot + nothing.length);
  return inserted(ctx, rest, lineEnd(rest, slot + 1), shifted(lines, under - column));
}

const inserted = (ctx: SpliceContext, text: string, at: number, lines: string): string =>
  `${text.slice(0, at)}${at > 0 && text.charAt(at - 1) !== '\n' ? ctx.eol : ''}${lines}${text.slice(at)}`;

/** Lines moved right or left by `by` columns, blank ones as they are. */
function shifted(lines: string, by: number): string {
  if (by === 0) return lines;
  return lines.split('\n').map((line) => (line.trim() === '' ? line : by > 0 ? ' '.repeat(by) + line : line.replace(new RegExp(`^ {0,${-by}}`), ''))).join('\n');
}

/** The moved item's keys named as its new list names them. */
function renamedIn(ctx: SpliceContext, text: string, { into, to, renamed }: MovePlan): string | null {
  let current: string | null = text;
  for (const [from, name] of Object.entries(renamed)) {
    const doc: FrontmatterDoc | null = current === null ? null : readFrontmatterDoc(current);
    if (doc === null) return null;
    if (entryAt(doc, [into, to, from]) === null) continue;
    const edit = renameKey({ ...ctx, doc }, [into, to, from], name);
    current = edit === null ? null : spliceText(doc.text, edit);
  }
  return current;
}
