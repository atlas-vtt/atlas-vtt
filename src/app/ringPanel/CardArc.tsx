import React, { useContext } from 'react';
import { Orbit } from 'lucide-react';
import type { TokenPreview } from '../packages/components/asset-manager/token-creator/types';
import { Button } from '../packages/components/primitives/button';
import { LabelTooltip } from '../packages/components/primitives/tooltip';
import type { OverArc } from '../tokenLooks/overArc';
import { t } from '../i18n';
import type { Size } from '../imageProcessing/imageJob';
import { cardShownLook, hasWholeArt } from './cardShown';
import { OverflowEditor } from './OverflowEditor';
import { CreatorRingContext, useCardRingDefaults, useOptionalApp } from './creatorCards';
import type { PanelChange } from './ringPanelModel';

interface CardArcProps {
  preview: TokenPreview;
  size: Size;
  /** Where the card's art comes over its ring; null while it stays inside. */
  arc: OverArc | null;
  framed: boolean;
  /** The handles are out; else the card shows its token as it will be. */
  open: boolean;
  onOpen: (open: boolean) => void;
  onChange: (change: PanelChange) => void;
  /** Hears whether the eraser is on. */
  onErasing: (erasing: boolean) => void;
}

/**
 * A card's own choice of where its art comes over the ring: a button on its art that brings out the handles, letting the
 * art over the ring where it was inside, and puts them away again.
 */
export function CardArc({ preview, size, arc, framed, open, onOpen, onChange, onErasing }: CardArcProps): React.JSX.Element {
  const { chooseArt } = useContext(CreatorRingContext);
  const defaults = useCardRingDefaults(useOptionalApp());
  const label = !framed ? t('ringPanel.noRingSelected') : t('ringPanel.arcAdjust');
  const press = (): void => {
    if (!framed) return;
    if (open) return onOpen(false);
    if (!arc) {
      // An edited token whose whole picture was not kept has nothing to show past its ring: it is asked for again.
      if (!hasWholeArt(preview, defaults)) return chooseArt?.(preview.id);
      onChange({ over: true });
    }
    onOpen(true);
  };
  return (
    <>
      {open && arc && <div className="atlas-token-card__over"><OverflowEditor art={cardShownLook(preview, defaults, size).art} size={size} arc={arc} onChange={(next) => onChange({ arc: next })} onErasing={onErasing} /></div>}
      <LabelTooltip label={label}>
        <Button
          variant="ghost"
          size="icon"
          className="atlas-token-card__arc"
          aria-pressed={open}
          aria-disabled={!framed || undefined}
          onClick={(event) => { event.stopPropagation(); press(); }}
          onDoubleClick={(event) => event.stopPropagation()}
        >
          <Orbit />
        </Button>
      </LabelTooltip>
    </>
  );
}
