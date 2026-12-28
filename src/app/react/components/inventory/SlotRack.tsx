import React from 'react';
import { EntriesMenu } from '../../../packages/components/shared/EntriesMenu';
import { MENU_SEPARATOR, type ContextMenuEntry } from '../context-menu/AtlasContextMenu';
import { t } from '../../../i18n';
import { ItemGlyph } from './ItemGlyph';
import { itemGlyph, slotGlyph, suitsSlot } from './itemGlyphs';
import { toneOf, type HeldStack, type WornSlot } from './inventoryRows';
import './slot-rack.scss';

interface SlotRackProps {
  readonly slots: readonly WornSlot[];
  /** What is carried and could be worn. */
  readonly carried: readonly HeldStack[];
  readonly disabled: boolean;
  /** Puts a copy into a slot, or takes it off (null). */
  readonly onEquip: (stack: HeldStack, slot: string | null) => void;
}

/** What a slot's menu offers: taking off what is worn, then what looks made for the slot, then the rest; any item goes into any slot. */
function slotEntries({ id, item: worn }: WornSlot, carried: readonly HeldStack[], onEquip: SlotRackProps['onEquip']): ContextMenuEntry[] {
  const entry = (stack: HeldStack): ContextMenuEntry => {
    const { item } = stack;
    return {
      type: 'item', label: item.name, leading: <ItemGlyph name={itemGlyph(item)} />, ...(item.type !== null && { detail: item.type }), onClick: () => onEquip(stack, id),
    };
  };
  const groups: ContextMenuEntry[][] = [
    worn === null ? [] : [{ type: 'item', label: t('inventory.takeOff', { item: worn.name }), onClick: () => onEquip({ item: worn, ids: [worn.id] }, null) }],
    carried.filter(({ item }) => suitsSlot(item, id)).map(entry),
    carried.filter(({ item }) => !suitsSlot(item, id)).map(entry),
  ];
  const entries = groups.filter((group) => group.length > 0).flatMap((group, index) => (index === 0 ? group : [MENU_SEPARATOR, ...group]));
  return entries.length > 0 ? entries : [{ type: 'item', label: t('inventory.empty'), disabled: true, onClick: () => undefined }];
}

/** The character's slots: a picture of what is worn in each, or of the slot while it is empty. Pressed, a slot offers what is carried. */
export function SlotRack({ slots, carried, disabled, onEquip }: SlotRackProps): React.JSX.Element {
  return (
    <div className="atlas-slot-rack">
      {slots.map((slot) => (
        <EntriesMenu key={slot.id} align="start" entries={() => slotEntries(slot, carried, onEquip)}>
          <button type="button" className="atlas-slot-rack__slot" data-worn={slot.item === null ? undefined : ''} data-rarity={slot.item === null ? undefined : toneOf(slot.item) ?? undefined} disabled={disabled}>
            <ItemGlyph name={slot.item === null ? slotGlyph(slot.id) : itemGlyph(slot.item)} className="atlas-slot-rack__glyph" />
            <span className="atlas-slot-rack__text">
              {slot.item !== null && <span className="atlas-slot-rack__item">{slot.item.name}</span>}
              {' '}
              <span className="atlas-slot-rack__name">{slot.name}</span>
            </span>
          </button>
        </EntriesMenu>
      ))}
    </div>
  );
}
