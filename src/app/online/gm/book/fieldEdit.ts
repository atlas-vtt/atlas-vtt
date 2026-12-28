import { isBlankValue, MAX_FIELD_TEXT, sheetBase, sheetFields, type BookFieldMessage, type SheetRaw } from '../../protocol/index.ts';
import { fieldPatches } from '../../../statblocks/editor/statblock-pane/valuePatches';
import { fieldByKey } from '../../../statblocks/model/fieldKeys';
import { withHeaderFields } from '../../../statblocks/model/templateHeader';
import type { FieldValue, TemplateField } from '../../../statblocks/model/templateTypes';
import { picksChoice } from '../../../statblocks/values/choicePicks';
import { textProblem, valueMisfit } from '../../../statblocks/values/valueFit';
import { countersAfterEdit } from './counterEdit.ts';
import { playerAccess } from './playerAccess.ts';
import { givenValue } from './sheetFields.ts';
import { noteMaxRoute } from './resourceMax.ts';
import { withCell } from './tableCellEdit.ts';
import {
  amongOptions, editableTemplate, inOptionOrder, isDice, isLine, isPlainList, playerReferences, referencesSafeIn, writtenValue,
  type CheckedEdit, type EditInputs, type PlayerReferences,
} from './statblockChecks.ts';

/** The types of value a page changes; any other field is never changed from a page. */
const EDITED = new Set<TemplateField['type']>(['text', 'markdown', 'number', 'rating', 'dice', 'choice', 'list', 'scores', 'pairs', 'counters']);

/** The types whose stored value a Table may show as rows of cells, and so the only ones a cell edit changes. */
const TABLED = new Set<TemplateField['type']>(['scores', 'pairs', 'list']);

const isNumber = (value: SheetRaw): value is number => typeof value === 'number';

/** A choice as a player picks it: one option (or their own words where it is open), several in the options' order, or picks with numbers as one line the field reads. */
function fitsChoice(field: TemplateField, value: SheetRaw): boolean {
  if (field.numbered === true) return isLine(value) && textProblem(field, value) === null;
  if (picksChoice(field)) return inOptionOrder(value, field.options ?? [], field.open === true);
  return amongOptions(value, field.options, field.open === true);
}

/** Whether a whole new value fits its field as a page writes it: of the field's kind, and within what a sheet holds. */
function fitsField(field: TemplateField, value: SheetRaw, references: PlayerReferences): boolean {
  switch (field.type) {
    case 'text': return isLine(value);
    case 'markdown': return typeof value === 'string' && [...value].length <= MAX_FIELD_TEXT;
    // A number, or text the field keeps as written (`+4 adv`, `10 + @dex`), as a note's own Number field does
    case 'number': case 'rating': return isNumber(value) || (isLine(value) && textProblem(field, value) === null);
    case 'dice': return isDice(value, references);
    case 'choice': return fitsChoice(field, value);
    case 'list': return isPlainList(value);
    case 'scores': case 'pairs': return typeof value === 'object' && value !== null && valueMisfit(field, value as FieldValue) === null;
    default: return false;
  }
}

/** The value a field holds once the edit is in (undefined: its key is deleted), or null where the edit does not fit it. */
function newValue(field: TemplateField, stored: FieldValue | undefined, message: BookFieldMessage, references: PlayerReferences): { readonly value: FieldValue | undefined } | null {
  // Counters change only their uses, the whole list at once; they are never cleared or edited cell by cell.
  if (field.type === 'counters') {
    const value = message.cell === undefined ? countersAfterEdit(field, stored, message.value) : null;
    return value === null ? null : { value };
  }
  if (message.cell !== undefined) {
    if (!TABLED.has(field.type)) return null;
    const next = withCell(field, stored, message.cell, message.value);
    // The whole new value is checked as any other: a cell may not make it something the field does not hold.
    if (next === null || next.value === undefined) return next;
    return fitsField(field, next.value, references) ? next : null;
  }
  if (isBlankValue(message.value)) return { value: undefined };
  return fitsField(field, message.value, references) ? { value: message.value as FieldValue } : null;
}

/**
 * A player's new value of one field of their own character's statblock, checked: the statblock is
 * a native one whose template reads as it was written, the sheet last sent to them offered the
 * field for editing and the template still lets players change it, the base they name is the value
 * the note holds now (with what this GM side wrote and has not seen read back), and the value fits
 * the field. A value of null, '' or [] deletes the key; a cell changes one value of a table, whose
 * whole new value is written against the old; Counters change only their uses (`countersAfterEdit`). Null where
 * anything of it is refused.
 */
export function checkFieldEdit(inputs: EditInputs, message: BookFieldMessage): CheckedEdit | null {
  const template = editableTemplate(inputs);
  if (template === null || inputs.sent === null || inputs.sent === undefined) return null;
  if (!sheetFields(inputs.sent).some((field) => field.key === message.key) || playerAccess(template, message.key) !== 'edit') return null;
  const field = fieldByKey(withHeaderFields(template).fields, message.key);
  const read = field === undefined ? undefined : inputs.read(field);
  if (field === undefined || read === undefined || !EDITED.has(field.type)) return null;
  const held = givenValue(read.value);
  if (held === undefined || sheetBase(held) !== message.base) return null;
  const references = playerReferences(inputs, template);
  // What the player wrote may name the note's values only as they were shown them
  if (!referencesSafeIn(message.value, references)) return null;
  const next = newValue(field, read.value, message, references);
  if (next === null) return null;
  return {
    patches: fieldPatches(field.key, read, next.value),
    written: [writtenValue(field.key, read, next.value)],
  };
}

/**
 * A maximum a player set of a resource of their character that their note's number field `key`
 * gives (`noteMaxRoute`: a plain number of a field they may change, in a native note whose template
 * reads as it was written and whose sheet was sent them editable), written as that field's new value
 * against what the note holds now. Null where anything of it is refused.
 */
export function checkMaxFieldEdit(inputs: EditInputs, key: string, max: number): CheckedEdit | null {
  const template = editableTemplate(inputs);
  if (template === null || noteMaxRoute(inputs.resolved, key) === null) return null;
  const field = fieldByKey(withHeaderFields(template).fields, key);
  const read = field === undefined ? undefined : inputs.read(field);
  if (field === undefined || read === undefined) return null;
  return { patches: fieldPatches(field.key, read, max), written: [writtenValue(field.key, read, max)] };
}
