import React, { useState } from 'react';
import type { TableColumn } from '../../model/tableGrid';
import type { DerivedRow } from '../../render/values/shownTable';
import { numericValue } from '../../values/numberText';
import { pairValue, withPairValue } from '../../values/pairValues';
import { valueText } from '../../values/valueText';
import { TableCellInput, type CellDraft } from '../table/TableCellInput';
import { useHostMarks } from '../values-sheet/sheetMarks';
import { usePaneEdit } from './paneEditContext';
import { fieldPatches } from './valuePatches';

/**
 * A number written beside a score (a save, a modifier) in the statblock pane: a press in its cell types it there. An
 * emptied one is worked out again where the template has a formula for it. The number itself rolls beside a note; in
 * another plugin's sheet, which checks what was read, every press types.
 */
export function PaneBesideCell({ row, column, content }: { row: DerivedRow; column: TableColumn | undefined; content: React.ReactNode }): React.ReactNode {
  const pane = usePaneEdit();
  const checking = useHostMarks() !== null;
  const [draft, setDraft] = useState<CellDraft | null>(null);
  const field = row.field ? pane.sheet.fields.get(row.field) : undefined;
  if (!field || !column || !pane.writable) return content;
  const name = column.key || column.name;
  const write = (text: string): void => {
    const read = pane.readFresh(field);
    const typed = text.trim();
    const next = withPairValue(read.value, name, column.name, typed === '' ? undefined : numericValue(typed) ?? typed);
    void pane.write(field, fieldPatches(field.key, read, next), { base: read.value, mine: next });
  };
  const open = (event: React.MouseEvent): void => {
    event.stopPropagation();
    const text = valueText(pairValue(pane.readFresh(field).value, name, column.name) ?? null);
    setDraft({ at: { row: 0, col: 0 }, text, written: text });
  };
  if (draft) {
    return (
      <TableCellInput
        rest={content}
        draft={draft}
        caret="all"
        label={`${column.name} ${row.label || field.label}`.trim()}
        onCommit={(_at, text) => write(text)}
        onKey={(event) => {
          if (event.key !== 'Enter' && event.key !== 'Escape') return false;
          setDraft(null);
          return true;
        }}
        onLeave={() => setDraft(null)}
        onPaste={() => null}
      />
    );
  }
  return <span className="atlas-sb-beside-cell" {...(checking ? { onClickCapture: open } : { onClick: open })}>{content}</span>;
}
