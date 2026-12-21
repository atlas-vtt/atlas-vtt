import React from 'react';
import type { CountersBlock, EntriesBlock, TemplateBlock } from '../../model/templateTypes';
import type { ShownCounters } from '../../render/blocks/CountersView';
import { CountersGrid } from '../../render/shared/CountersGrid';
import { AddEntryRow } from '../../render/shared/AddEntryRow';
import type { ValueEditing } from '../../render/valueSlot';
import { InertTokenSocket } from '../token-socket/InertTokenSocket';
import { renderTemplateTable } from './TemplateTable';

/** The template editor links no token: its Image block is the socket without its panel. */
function slot(block: TemplateBlock, values: React.ReactNode): React.ReactNode {
  return block.type === 'image' ? <InertTokenSocket block={block} art={values} /> : values;
}

function addEntry(_block: EntriesBlock, label: string, iconOnly: boolean): React.ReactNode {
  return <AddEntryRow label={label} iconOnly={iconOnly} />;
}

/** A Counters block as the note view draws it, its pips inert. */
function counters(_block: CountersBlock, shown: ShownCounters): React.ReactNode {
  return <CountersGrid {...shown} controls={{}} />;
}

/**
 * The template editor's values (§2.1): drawn as the note view draws them, so
 * the card is the same; the Image block shows the note view's token socket,
 * a list of abilities the note view's "Add ability" control, Counters their pips, inert, and a
 * Table its starting table, typed and shaped in place (`TemplateTable`). A
 * tile just placed is drawn as it will be once named.
 */
export const EDITOR_VALUE_EDITING: ValueEditing = { slot, addEntry, counters, table: renderTemplateTable, drawsUnnamed: true };

/** A tile drawn beside the card (a drag's copy, the insert menu's preview): as on the card, its table drawn and never typed. */
export const PREVIEW_VALUE_EDITING: ValueEditing = { slot, addEntry, counters, drawsUnnamed: true };
