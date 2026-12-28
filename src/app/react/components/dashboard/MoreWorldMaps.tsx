import React, { useId } from 'react';
import { ArrowDown, ArrowUp, Plus, X } from 'lucide-react';
import { MAX_WORLD_MAPS } from '../../../campaigns/worldMaps';
import { Button } from '../../../packages/components/primitives/button';
import { LabelTooltip } from '../../../packages/components/primitives/tooltip';
import { t } from '../../../i18n';
import type { WorldMapChoice } from './libraryPictures';
import { WorldMapPicker, WorldMapThumb } from './WorldMapPicker';

interface MoreWorldMapsProps {
  /** All the campaign's world maps in order. */
  order: readonly string[];
  /** Whether the first is the card's own picture above; one that left the library has none and stands in the list. */
  firstAbove: boolean;
  choices: WorldMapChoice[];
  disabled: boolean;
  onOrder: (order: readonly string[]) => void;
  /** Opens a map for placing pins. */
  onOpen: (choice: WorldMapChoice) => void;
}

/** `order` with the map at `from` moved to `to`. */
function moved(order: readonly string[], from: number, to: number): string[] {
  const next = [...order];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

/**
 * The campaign's further world maps under its first, in the order players switch between them: each opens
 * for its pins, moves up (above the first too) or down, or goes; and a map of the library is added after them.
 */
export function MoreWorldMaps({ order, firstAbove, choices, disabled, onOrder, onOpen }: MoreWorldMapsProps): React.JSX.Element {
  const addId = useId();
  const above = firstAbove ? 1 : 0;
  return (
    <div className="world-map-more">
      {order.length > 1 && (
        <ul className="world-map-more__list">
          {order.slice(above).map((id, index) => {
            const at = index + above;
            const choice = choices.find((candidate) => candidate.id === id);
            const name = choice?.name ?? t('campaign.mapGone');
            return (
              <li key={id} className="world-map-more__row">
                <button type="button" className="world-map-more__open" disabled={choice === undefined} onClick={() => choice && onOpen(choice)}>
                  <WorldMapThumb choice={choice} />
                  <span className="world-map-more__name">{name}</span>
                </button>
                <LabelTooltip label={t('campaign.moveMapUp', { name })}>
                  <Button variant="ghost" className="world-map-more__key" disabled={disabled || at === 0} onClick={() => onOrder(moved(order, at, at - 1))}><ArrowUp aria-hidden="true" /></Button>
                </LabelTooltip>
                <LabelTooltip label={t('campaign.moveMapDown', { name })}>
                  <Button variant="ghost" className="world-map-more__key" disabled={disabled || at === order.length - 1} onClick={() => onOrder(moved(order, at, at + 1))}><ArrowDown aria-hidden="true" /></Button>
                </LabelTooltip>
                <LabelTooltip label={t('campaign.removeMap', { name })}>
                  <Button variant="ghost" className="world-map-more__key" disabled={disabled} onClick={() => onOrder(order.filter((other) => other !== id))}><X aria-hidden="true" /></Button>
                </LabelTooltip>
              </li>
            );
          })}
        </ul>
      )}
      {order.length < MAX_WORLD_MAPS && (
        <WorldMapPicker
          choices={choices.filter((choice) => !order.includes(choice.id))}
          value={undefined}
          onChange={(id) => onOrder([...order, id])}
          labelledBy={addId}
          disabled={disabled}
          className="world-map-more__picker"
          triggerClassName="world-map-more__add"
        >
          <Plus aria-hidden="true" />
          <span id={addId}>{t('campaign.addWorldMap')}</span>
        </WorldMapPicker>
      )}
    </div>
  );
}
