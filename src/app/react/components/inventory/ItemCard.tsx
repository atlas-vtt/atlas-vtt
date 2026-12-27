import React, { useCallback, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import type { BookItem } from '../../../online/protocol/index';
import { portalHost } from '../../../host/portalHost';
import { useDialogEscape } from '../../../packages/components/primitives/useDialogEscape';
import { t } from '../../../i18n';
import { usePlaceAtTile } from '../dm-screen/sound/usePlaceAtTile';
import { LootInlineText } from '../loot/LootInlineText';
import { itemGlyph } from './itemGlyphs';
import { ItemGlyph } from './ItemGlyph';
import { toneOf } from './inventoryRows';
import './item-card.scss';

interface ItemCardProps {
  readonly item: BookItem;
  /** Who of the players added it; null for the GM's own. */
  readonly added: string | null;
  /** The item's name in its line, which the card hangs from. */
  readonly anchor: HTMLElement;
  /** Opened by a key: the card takes the focus, so its text is read out and scrolls with the arrows. */
  readonly takesFocus: boolean;
  readonly onClose: () => void;
}

/**
 * What an item says, on a card at its line, as on the players' page: its name and rarity, its text, its properties and
 * its value. A press elsewhere or Escape closes it, as a second press on the line does.
 */
export function ItemCard({ item, added, anchor, takesFocus, onClose }: ItemCardProps): React.JSX.Element {
  const card = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLDivElement>(null);
  const leave = useCallback(() => {
    onClose();
    // To the line only from the card: given to one a pointer opened, it would leave the line's buttons showing.
    if (takesFocus) anchor.focus({ preventScroll: true });
  }, [anchor, onClose, takesFocus]);
  useDialogEscape(card, leave);
  const place = usePlaceAtTile(card, anchor, onClose, { opener: anchor.closest('tr') ?? anchor, scroller: text, fromStart: true });
  // Unseen until it is placed, and what is unseen takes no focus.
  const placed = place !== null;
  useEffect(() => {
    if (takesFocus && placed) card.current?.focus({ preventScroll: true });
  }, [takesFocus, placed]);
  const lines = [...item.properties, ...(item.price === null ? [] : [{ label: t('inventory.value'), value: item.price }])];

  return createPortal(
    <div
      ref={card} role="dialog" aria-label={item.name} tabIndex={-1} className="atlas-vtt-plugin atlas-inventory-card" data-rarity={toneOf(item) ?? undefined} data-side={place?.side}
      style={{ left: place?.left ?? 0, top: place?.top ?? 0, maxHeight: place?.maxHeight ?? undefined, visibility: placed ? undefined : 'hidden' }}
      // The page goes on from the item, not from the end of the document, where the card stands.
      onKeyDown={(event) => event.key === 'Tab' && leave()}
    >
      <div ref={text} className="atlas-inventory-card__text">
        <header className="atlas-inventory-card__head">
          <ItemGlyph name={itemGlyph(item)} />
          <div className="atlas-inventory-card__title">
            <h3>{item.name}</h3>
            {item.type !== null && <p><LootInlineText text={item.type} /></p>}
          </div>
          {item.rarity !== null && <span className="atlas-inventory-card__rarity"><LootInlineText text={item.rarity} /></span>}
        </header>
        {item.description !== null && <p className="atlas-inventory-card__description"><LootInlineText text={item.description} /></p>}
        {lines.length > 0 && (
          <dl className="atlas-inventory-card__lines">
            {lines.map(({ label, value }, index) => (
              <div key={`${label}-${index}`}>
                <dt>{label}</dt>
                <dd><LootInlineText text={value} /></dd>
              </div>
            ))}
          </dl>
        )}
        {item.description === null && lines.length === 0 && <p className="atlas-inventory-card__note">{t('inventory.noText')}</p>}
        {added !== null && <p className="atlas-inventory-card__note">{added}</p>}
      </div>
    </div>,
    portalHost(anchor.ownerDocument),
  );
}
