import { MAX_ABILITIES, type AbilityInput, type BookAbilityMessage, type SheetRaw } from '../../protocol/index.ts';
import { fieldPatches } from '../../../statblocks/editor/statblock-pane/valuePatches';
import { fieldByKey } from '../../../statblocks/model/fieldKeys';
import type { EntryExtraShape, EntryShape, FieldValue, StatblockTemplate } from '../../../statblocks/model/templateTypes';
import { deepEqual, findItemIndex, isFieldMap } from '../../../statblocks/notes/listIdentity';
import type { NotePatch } from '../../../statblocks/notes/patchTypes';
import { keyedEntryItems } from '../../../statblocks/values/entryKeys';
import { entryName, entryNameKey, entryTextKey, entryTextKeyOf } from '../../../statblocks/values/entryValues';
import type { FieldRead } from '../../../statblocks/values/fieldValues';
import { entryCounter, withEntryCounter } from '../../../statblocks/values/entryCounters';
import { movedAbility, usedAbility, type HeldList } from './abilityPlace.ts';
import { abilityLink, shownAbilityName } from './abilityLinks.ts';
import { playerAccess } from './playerAccess.ts';
import {
  amongOptions, clears, editableTemplate, inOptionOrder, isDice, isLine, isPlainList, playerReferences, referencesSafeIn, writtenValue, type CheckedEdit, type EditInputs, type PlayerReferences,
} from './statblockChecks.ts';

/** An edit of one ability in its list; its uses spent and its place are `abilityPlace.ts`'s. */
type ListEdit = Exclude<BookAbilityMessage, { op: 'use' | 'move' }>;

/** Whether a part's value fits the part as the template shapes it. */
function fitsPart(shape: EntryExtraShape, value: SheetRaw, references: PlayerReferences): boolean {
  switch (shape.type) {
    case 'text': return isLine(value);
    case 'number': return typeof value === 'number';
    case 'list': return isPlainList(value);
    case 'dice': return isDice(value, references);
    case 'choice': return shape.several === true ? inOptionOrder(value, shape.options ?? [], false) : amongOptions(value, shape.options, false);
  }
}

/** The parts of an ability as the note keeps them, in the template's order, empty ones left out; null where one is no part of the list or does not fit it. */
function abilityParts(shape: EntryShape | undefined, parts: AbilityInput['parts'], references: PlayerReferences): [string, FieldValue][] | null {
  const extras = shape?.extras ?? [];
  if (Object.keys(parts).some((key) => !extras.some((extra) => extra.key === key))) return null;
  const kept: [string, FieldValue][] = [];
  for (const extra of extras) {
    const value = Object.hasOwn(parts, extra.key) ? parts[extra.key] : undefined;
    if (value === undefined || clears(value)) continue;
    if (!fitsPart(extra, value, references)) return null;
    kept.push([extra.key, value as FieldValue]);
  }
  return kept;
}

/** An ability with the uses its player gave it, those spent kept; as it is where they gave none. */
function withUses(item: FieldValue, shape: EntryShape | undefined, { counter }: AbilityInput): FieldValue {
  if (counter === undefined || shape?.counters !== true) return item;
  return withEntryCounter(item, counter === null ? null : { ...counter, used: entryCounter(item, shape)?.used ?? 0 });
}

/** A new ability exactly as the page predicts it: `{ [nameKey]: name, [textKey]: text, ...parts }`, empty values left out. */
function newAbility(shape: EntryShape | undefined, entry: AbilityInput, parts: readonly [string, FieldValue][]): FieldValue {
  return withUses({ [entryNameKey(shape)]: entry.name, ...Object.fromEntries(parts), ...(entry.text !== '' && { [entryTextKey(shape)]: entry.text }) }, shape, entry);
}

/**
 * Whether an edit leaves an ability's name as the note holds it: the name is a link, and the player
 * sent the words it shows them (`shownAbilityName`). A link too long for a line reaches their form
 * as those words alone, so saving the ability must not write them over the link.
 */
function keepsLinkedName(item: FieldValue, shape: EntryShape | undefined, sent: string): boolean {
  const held = entryName(item, shape);
  return held !== undefined && abilityLink(held) !== null && shownAbilityName(held) === sent;
}

/** An ability with its name, text and parts replaced in place; keys the template does not show are kept. One written as text alone becomes a new ability. */
function editedAbility(item: FieldValue, shape: EntryShape | undefined, entry: AbilityInput, parts: readonly [string, FieldValue][]): FieldValue {
  if (!isFieldMap(item)) return newAbility(shape, entry, parts);
  const textKey = entryTextKeyOf(item, shape);
  const name: [string, FieldValue][] = keepsLinkedName(item, shape, entry.name) ? [] : [[entryNameKey(shape), entry.name]];
  const wanted = new Map<string, FieldValue | undefined>([...name, [textKey, entry.text === '' ? undefined : entry.text]]);
  for (const extra of shape?.extras ?? []) wanted.set(extra.key, undefined);
  for (const [key, value] of parts) wanted.set(key, value);
  const edited: Record<string, FieldValue> = {};
  for (const [key, value] of Object.entries(item)) {
    const next = wanted.has(key) ? wanted.get(key) : value;
    if (next !== undefined) edited[key] = next;
  }
  for (const [key, value] of wanted) if (value !== undefined && !Object.hasOwn(edited, key)) edited[key] = value;
  return withUses(edited, shape, entry);
}

/** The list as it is once the edit is in, and where it changed; null where the edit names an ability the list does not hold. */
function editedList(items: readonly FieldValue[], read: FieldRead, shape: EntryShape | undefined, message: ListEdit, parts: readonly [string, FieldValue][]): { list: FieldValue[]; at: number } | null {
  const keyed = keyedEntryItems(read.value);
  const indexOf = (key: string): number | undefined => keyed.find((entry) => entry.key === key)?.index;
  if (message.op === 'add') {
    const after = message.after === null ? -1 : indexOf(message.after);
    if (after === undefined || items.length >= MAX_ABILITIES) return null;
    const at = after + 1;
    return { list: [...items.slice(0, at), newAbility(shape, message.entry, parts), ...items.slice(at)], at };
  }
  const at = indexOf(message.key);
  const item = at === undefined ? undefined : items[at];
  if (at === undefined || item === undefined) return null;
  if (message.op === 'remove') return { list: items.filter((_, index) => index !== at), at };
  return { list: items.map((held, index) => (index === at ? editedAbility(held, shape, message.entry, parts) : held)), at };
}

/**
 * The patches of one list edit: the writer's own operations on a stored list, which find the item
 * by its content and so compare and swap; the whole list against the old one where those would
 * find another item (an equal one before it), and where the note keeps the list as one entry or
 * under a key it had before a rename.
 */
function listPatches(key: string, read: FieldRead, items: readonly FieldValue[], message: ListEdit, next: { list: FieldValue[]; at: number }): NotePatch[] {
  const whole = (): NotePatch[] => fieldPatches(key, read, next.list);
  if (!Array.isArray(read.value) || read.viaFormerKey) return whole();
  const { at, list } = next;
  if (message.op === 'remove') {
    const item = items[at];
    return item === undefined ? whole() : [{ op: 'remove', list: read.key, item }];
  }
  const item = list[at];
  if (item === undefined) return whole();
  if (message.op === 'edit') {
    const base = items[at];
    return base === undefined || deepEqual(base, item) ? [] : [{ op: 'set', path: [read.key, at], base, next: item }];
  }
  const after = at === 0 ? null : items[at - 1] ?? null;
  const placed = after === null || findItemIndex(items, after) === at - 1;
  return placed && !deepEqual(items[at], item) ? [{ op: 'insert', list: read.key, after, item }] : whole();
}

/**
 * Whether an edit writes a link as an ability's name: the player is shown what such a name links
 * (`readEntry`), so only the GM writes one. A player keeps the link an ability's name holds, and
 * may change everything else of it.
 */
function writesLink(items: readonly FieldValue[], shape: EntryShape | undefined, message: ListEdit, at: number): boolean {
  if (message.op === 'remove' || abilityLink(message.entry.name) === null) return false;
  return message.op === 'add' || entryName(items[at], shape) !== message.entry.name;
}

/** Whether an ability may carry the uses a player gave it: its list lets it, and a rest they come back after is one of the template's. */
function fitsUses(template: StatblockTemplate, shape: EntryShape | undefined, { counter }: AbilityInput): boolean {
  return counter === undefined || (shape?.counters === true && (counter === null || counter.reset === null || (template.recovery ?? []).some((button) => button.id === counter.reset)));
}

/** A player's move of an ability, within its list or to another tab of its component: both lists theirs to change. */
function checkMove(inputs: EditInputs, template: StatblockTemplate | null, message: Extract<BookAbilityMessage, { op: 'move' }>): CheckedEdit | null {
  const holds = (list: string) => (tabs: readonly { readonly list: string }[]): boolean => tabs.some((tab) => tab.list === list);
  const offered = inputs.sent?.abilities.some(({ access, spells, tabs }) => access === 'edit' && spells !== true && holds(message.list)(tabs) && holds(message.to)(tabs));
  if (template === null || offered !== true) return null;
  const listOf = (key: string): HeldList | null => {
    const field = playerAccess(template, key) === 'edit' ? fieldByKey(template.fields, key) : undefined;
    const read = field === undefined ? undefined : inputs.read(field);
    return field?.type === 'entries' && read !== undefined ? { field, read } : null;
  };
  const from = listOf(message.list);
  const to = listOf(message.to);
  return from === null || to === null ? null : movedAbility(from, to, message);
}

/**
 * A player's change of an ability list of their own character's statblock, checked: the statblock
 * is a native one whose template reads as it was written, the sheet last sent to them offered the
 * list for editing and the template still lets players change it, an ability it names is one the
 * list holds now (with what this GM side wrote and has not seen read back), and the parts fit the
 * list's shape. The player owns the whole list: they add after any ability (first for none),
 * change one (its name, text and parts; keys the template does not show stay) or remove one.
 * Null where anything of it is refused.
 */
export function checkAbilityEdit(inputs: EditInputs, message: BookAbilityMessage): CheckedEdit | null {
  const template = editableTemplate(inputs);
  if (message.op === 'move') return checkMove(inputs, template, message);
  const offered = inputs.sent?.abilities.some((component) => component.access === 'edit' && component.spells !== true && component.tabs.some((tab) => tab.list === message.list));
  if (template === null || offered !== true || playerAccess(template, message.list) !== 'edit') return null;
  const field = fieldByKey(template.fields, message.list);
  const read = field === undefined ? undefined : inputs.read(field);
  if (field?.type !== 'entries' || read === undefined) return null;
  if (message.op === 'use') return usedAbility({ field, read }, message);
  const references = playerReferences(inputs, template);
  // An ability's name, text and parts may name the note's values only as the player was shown them
  if (message.op !== 'remove' && !referencesSafeIn(message.entry, references)) return null;
  const parts = message.op === 'remove' ? [] : abilityParts(field.entry, message.entry.parts, references);
  if (parts === null || (message.op !== 'remove' && !fitsUses(template, field.entry, message.entry))) return null;
  const items = Array.isArray(read.value) ? read.value : keyedEntryItems(read.value).map((entry) => entry.item);
  const next = editedList(items, read, field.entry, message, parts);
  if (next === null || writesLink(items, field.entry, message, next.at)) return null;
  return {
    patches: listPatches(field.key, read, items, message, next),
    written: [writtenValue(field.key, read, next.list)],
  };
}
