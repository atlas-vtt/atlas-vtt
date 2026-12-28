import type { AbilityComponent, AbilityTab } from './bookAbilities.ts';
import type { BookStatblock, SheetNode, SheetValue } from './bookStatblock.ts';
import type { BookAbilityMessage, BookFieldMessage, BookListMessage } from './bookStatblockEdits.ts';
import type { SheetField, SheetRaw } from './sheetValues.ts';

/** Every value of a statblock its player may change, wherever the sheet shows it (sigils, blocks, tables, tracks, counters). */
export function sheetFields(statblock: BookStatblock): SheetField[] {
  const fields: SheetField[] = [];
  const ofValue = (value: SheetValue | undefined): void => void (value?.field && fields.push(value.field));
  const walk = (nodes: readonly SheetNode[]): void => {
    for (const node of nodes) {
      if (node.k === 'section' || node.k === 'row') walk(node.nodes);
      else if (node.k === 'tabs') for (const tab of node.tabs) walk(tab.nodes);
      else if (node.k === 'value') ofValue(node.value);
      else if (node.k === 'metric') node.values.forEach(ofValue);
      else if ((node.k === 'table' || node.k === 'track' || node.k === 'counters') && node.field !== null) fields.push(node.field);
    }
  };
  Object.values(statblock.sigils).forEach(ofValue);
  walk(statblock.blocks);
  return fields;
}

/** The component and tab that keep a list the player may change, or null. */
export function editableTab(statblock: BookStatblock, list: string): { readonly component: AbilityComponent; readonly tab: AbilityTab } | null {
  if (!statblock.editable) return null;
  for (const component of statblock.abilities) {
    const tab = component.access === 'edit' ? component.tabs.find((held) => held.list === list) : undefined;
    if (tab !== undefined) return { component, tab };
  }
  return null;
}

/** A player's edit of their character's statblock: a value, an entry of a list, or an ability. */
export type StatblockEditMessage = BookFieldMessage | BookAbilityMessage | BookListMessage;

/**
 * What a statblock holds of the thing an edit is about (`writeBase`): the base of its value, the keys of
 * its list, the uses spent. Undefined where the player is not offered to change it, so what it holds
 * never tells. Page and GM's Atlas each read it off the statblock as this player is shown it, never off
 * the note, which may hold what the player does not see.
 */
export function heldInStatblock(statblock: BookStatblock | null, edit: StatblockEditMessage): SheetRaw | undefined {
  if (statblock?.editable !== true) return undefined;
  if (edit.t !== 'book-ability') return sheetFields(statblock).find((field) => field.key === edit.key)?.base;
  const keys = (list: string): readonly string[] | undefined => editableTab(statblock, list)?.tab.entries.map(({ key }) => key);
  if (edit.op === 'use') {
    const entries = editableTab(statblock, edit.list)?.tab.entries;
    return entries && (entries.find(({ key }) => key === edit.key)?.counter?.used ?? null);
  }
  const [from, to] = [keys(edit.list), edit.op === 'move' ? keys(edit.to) : []];
  return from === undefined || to === undefined ? undefined : [...from, ...to];
}
