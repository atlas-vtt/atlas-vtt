import React from 'react';
import { Check, Crosshair, TriangleAlert } from 'lucide-react';
import type { CellAt } from '../../model/tableGrid';
import type { FieldKey } from '../../model/templateTypes';
import { LabelTooltip } from '../../../packages/components/primitives/tooltip';
import { cellKey, useHostMarks, type HostMark } from './sheetMarks';
import { t } from '../../../i18n';

/** A press on the mark is its own: it starts no editing of the value or the cell it stands in. */
const keep = (event: React.SyntheticEvent): void => event.stopPropagation();

/**
 * A plugin's word about a value, beside it: a doubt is a warning sign whose tooltip says it, and a
 * check that accepts the value as it is, where the plugin takes the answer; a change the plugin made
 * is a small muted dot whose tooltip says so.
 */
export function FieldMark({ markKey, mark }: { markKey: string; mark: HostMark }): React.JSX.Element {
  const accept = useHostMarks()?.accept ?? null;
  const label = t('statblockEditor.markAccept');
  if (mark.tone === 'changed') {
    return (
      <span className="atlas-sb-field-mark" data-mark={markKey} onPointerDown={keep} onClick={keep}>
        <LabelTooltip label={mark.text} multiline>
          <span className="atlas-sb-field-mark__changed" role="img" aria-label={mark.text} tabIndex={0} />
        </LabelTooltip>
      </span>
    );
  }
  return (
    <span className="atlas-sb-field-mark" data-mark={markKey} onPointerDown={keep} onClick={keep}>
      <LabelTooltip label={mark.text} multiline>
        <span className="atlas-sb-field-mark__sign" role="img" aria-label={mark.text} tabIndex={0}>
          <TriangleAlert aria-hidden />
        </span>
      </LabelTooltip>
      {accept && (
        <LabelTooltip label={label}>
          <button type="button" className="atlas-sb-field-mark__accept" aria-label={label} onClick={() => accept(markKey)}>
            <Check aria-hidden />
          </button>
        </LabelTooltip>
      )}
    </span>
  );
}

/** Beside a value of a plugin's sheet, shown while its block is under the pointer: the user points at where the value stands in the plugin's source. */
export function FieldFix({ fieldKey, fix }: { fieldKey: string; fix: (key: string) => void }): React.JSX.Element {
  const label = t('statblockEditor.markFix');
  return (
    <span className="atlas-sb-field-fix" onPointerDown={keep} onClick={keep}>
      <LabelTooltip label={label}>
        <button type="button" className="atlas-sb-field-fix__button" aria-label={label} data-fix={fieldKey} onClick={() => fix(fieldKey)}>
          <Crosshair aria-hidden />
        </button>
      </LabelTooltip>
    </span>
  );
}

/** A Table's cell `content`, followed by the mark on its value where it has one: only the first row's values are addressed. */
export function MarkedCell({ field, at, children }: { field: FieldKey; at: CellAt; children: React.ReactNode }): React.ReactNode {
  const host = useHostMarks();
  const key = cellKey(field, at.col);
  const mark = host && at.row === 0 ? host.marks.get(key) : undefined;
  if (mark === undefined) return children;
  return (
    <>
      {children}
      <FieldMark markKey={key} mark={mark} />
    </>
  );
}
