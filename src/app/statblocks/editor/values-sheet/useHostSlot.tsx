import React from 'react';
import type { TemplateBlock, TemplateField } from '../../model/templateTypes';
import { boundField } from '../../model/treeQueries';
import { TABLE_COL_ATTRIBUTE, TABLE_ROW_ATTRIBUTE } from '../../render/blocks/tableAttributes';
import { noteTable } from '../../values/tableValues';
import type { PaneEditController } from '../statblock-pane/paneEditContext';
import { FieldFix, FieldMark } from './FieldMark';
import { blockMarks, cellKey, cellOf, useHostMarks } from './sheetMarks';

type HoverHandlers = Pick<React.HTMLAttributes<HTMLElement>, 'onPointerOver' | 'onPointerLeave'>;

/** What a plugin's sheet adds to a block's values: the marks beside them, and the handlers that tell which value the pointer is over. */
export interface HostSlot {
  readonly marks: React.ReactNode[];
  /** Null beside a note: its values are drawn as they always are. */
  readonly hover: HoverHandlers | null;
}

const NONE: HostSlot = { marks: [], hover: null };

/** The cell of a Table's first row under the pointer: the cell itself, or in a table drawn as lines the row it stands in. */
function columnAt(target: EventTarget | null): number | null {
  const node = target as { closest?: (selector: string) => Element | null } | null;
  if (typeof node?.closest !== 'function') return null;
  const selector = `[${TABLE_COL_ATTRIBUTE}]`;
  const cell = node.closest(selector) ?? node.closest('tr')?.querySelector(selector);
  if (cell?.getAttribute(TABLE_ROW_ATTRIBUTE) !== '0') return null;
  const col = Number(cell.getAttribute(TABLE_COL_ATTRIBUTE));
  return Number.isInteger(col) ? col : null;
}

/** The ability of a list under the pointer, by its place in the list; null beside them all. */
function itemAt(target: EventTarget | null): number | null {
  const node = target as { closest?: (selector: string) => Element | null } | null;
  const item = typeof node?.closest === 'function' ? node.closest('[data-item-index]')?.getAttribute('data-item-index') : null;
  return item === null || item === undefined ? null : Number(item);
}

/**
 * The host plugin's part in one slot of the sheet (`fields`: the values the slot shows): its marks,
 * those on a Table's cells left to the cells, the crosshair that points at the slot's value in the
 * plugin's source, and the value under the pointer, a Table's by its cell and an ability by its place in the list.
 */
export function useHostSlot(pane: PaneEditController, block: TemplateBlock, fields: readonly TemplateField[]): HostSlot {
  const host = useHostMarks();
  if (!host) return NONE;
  const table = block.type === 'scores' ? fields.find((field) => field.key === block.field) : undefined;
  const grid = table ? noteTable(pane.read(table).value, table) : null;
  const inCell = (key: string): boolean => {
    const col = table ? cellOf(key, table.key) : null;
    return col !== null && grid !== null && grid.rows.length > 0 && col < grid.columns.length;
  };
  const marks = blockMarks(host.marks, fields.map((field) => field.key), inCell).map(([key, mark]) => <FieldMark key={key} markKey={key} mark={mark} />);
  // A block that only works its values out (experience from a challenge rating) edits none, and names the one it shows.
  const own = fields[0]?.key ?? boundField(block) ?? null;
  // A slot that edits no value (a part worked out from another) has none.
  const pointed = fields[0]?.key;
  if (host.fix && pointed !== undefined) marks.push(<FieldFix key={`fix:${pointed}`} fieldKey={pointed} fix={host.fix} />);
  return {
    marks,
    hover: {
      onPointerOver: (event) => {
        const list = table?.key ?? (block.type === 'entries' ? own : null);
        const at = table ? columnAt(event.target) : itemAt(event.target);
        host.hover(list && at !== null ? cellKey(list, at) : own);
      },
      onPointerLeave: () => host.hover(null),
    },
  };
}
