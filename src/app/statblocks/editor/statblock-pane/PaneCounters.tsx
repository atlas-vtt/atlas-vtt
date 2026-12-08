import React from 'react';
import { t } from '../../../i18n';
import { confirmAction } from '../../../ui/confirmDialog';
import type { CountersBlock } from '../../model/templateTypes';
import type { ShownCounters } from '../../render/blocks/CountersView';
import { CountersGrid, type CounterControls } from '../../render/shared/CountersGrid';
import { shownCounterRows, withCounterDetails, withCounterPressed, withCounterRemoved, withCounterReset } from '../../values/counterValues';
import { CounterResetPicker } from './CounterResetPicker';
import { usePaneEdit } from './paneEditContext';
import { usePaneRecoveryContext } from './usePaneRecovery';
import { writeCounters } from './counterWrites';
import { AddCounterRow } from '../../render/shared/AddCounter';
import { CounterInlineEditor } from './CounterInlineEditor';

/**
 * A Counters block in the statblock pane: a press on a pip, − or + sets that
 * row's uses, and its maximum input sets that row's maximum, each with one
 * write of the field. A statblock that showed its template's preset rows gets
 * them as its own with the first change. Beside a player character's note with
 * recovery buttons, each row also names the rest that gives its uses back.
 */
function PaneCounters({ block, shown, add }: { block: CountersBlock; shown: ShownCounters; add?: React.ReactNode }): React.JSX.Element {
  const pane = usePaneEdit();
  const recovery = usePaneRecoveryContext();
  const field = pane.sheet.fields.get(block.field);
  const adding = pane.editing?.blockId === block.id && pane.editing.field === field?.key;
  const addItem = adding ? undefined : add;

  if (!field || !pane.writable) return <CountersGrid {...shown} add={addItem} />;
  const controls: CounterControls = {
    use: (index, press) => void writeCounters(pane, field, (value) => withCounterPressed(field, value, index, press)),
    after: recovery ? ({ row, index }) => (
      <CounterResetPicker row={row} buttons={recovery.buttons} disabled={!pane.writable}
        onPick={(reset) => void writeCounters(pane, field, (value) => withCounterReset(field, value, index, reset))} />
    ) : undefined,
    configure: (index, { name, max }) => void writeCounters(pane, field, (value) => withCounterDetails(field, value, index, name, max)),
    remove: async ({ row, index }, skipConfirmation) => {
      const confirmed = skipConfirmation || await confirmAction({
        title: t('statblock.counterRemove', { name: row.name }),
        message: [t('statblock.counterRemoveConfirm', { name: row.name })],
        confirmLabel: t('common.remove'),
        destructive: true,
      });
      if (!confirmed) return false;
      let removed = true;
      await writeCounters(pane, field, (value) => {
        const current = shownCounterRows(field, value)?.[index];
        if (!current || current.name !== row.name || current.max !== row.max || current.used !== row.used
          || current.reset !== row.reset || current.regain !== row.regain) {
          pane.announce(t('statblock.counterRemoveChanged'));
          removed = false;
          return null;
        }
        return withCounterRemoved(field, value, index);
      });
      return removed;
    },
  };
  const editor = adding ? <CounterInlineEditor block={block} field={field} /> : null;
  return <CountersGrid {...shown} controls={controls} add={addItem} editor={editor} />;
}

/** The pane's `ValueEditing.counters`. */
export function renderPaneCounters(block: CountersBlock, shown: ShownCounters, add?: React.ReactNode): React.ReactNode {
  return <PaneCounters block={block} shown={shown} add={add} />;
}

function PaneAddCounter({ block, label, iconOnly }: { block: CountersBlock; label: string; iconOnly: boolean }): React.JSX.Element {
  const pane = usePaneEdit();
  const field = pane.spots.byBlock.get(block.id)?.find((each) => each.type === 'counters');
  const adding = pane.editing?.blockId === block.id;
  const onAdd = field && pane.writable && !adding ? (): void => pane.start({ blockId: block.id, field: field.key }) : undefined;

  return <AddCounterRow onAdd={onAdd} label={label} iconOnly={iconOnly} />;
}

export function renderPaneAddCounter(block: CountersBlock, label: string, iconOnly: boolean): React.ReactNode {
  return <PaneAddCounter block={block} label={label} iconOnly={iconOnly} />;
}