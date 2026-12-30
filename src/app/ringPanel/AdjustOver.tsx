import React, { useState } from 'react';
import { Button } from '../packages/components/primitives/button';
import { TokenPortrait } from '../packages/components/shared/TokenPortrait';
import type { OverArc } from '../tokenLooks/overArc';
import { layOutLook } from '../tokenLooks/lookLayout';
import { PORTRAIT_FOOTPRINT, type PortraitLook } from '../tokenLooks/portraitLayout';
import { t } from '../i18n';
import { useImageSize } from './creatorCards';
import { OverflowEditor } from './OverflowEditor';

interface AdjustOverProps {
  /** The token as it shows now, and its art's address. */
  look: PortraitLook;
  art: string | null;
  arc: OverArc;
  /** The arc chosen, or null where nothing is to change. */
  onDone: (arc: OverArc | null) => void;
}

/** Where the art comes over the ring, chosen on a large picture of the token: in the ring panel where no card shows it. */
export function AdjustOver({ look, art, arc, onDone }: AdjustOverProps): React.JSX.Element {
  const [draft, setDraft] = useState(arc);
  const source = look.shown.art;
  const own = !source.picture && layOutLook(look.shown, PORTRAIT_FOOTPRINT, { width: 1, height: 1 }).parts.find(part => part.part === 'art');
  // Square until it is known: that is as far as the art can reach.
  const size = useImageSize((source.picture && look.pictureUrl(source.picture)) ?? art ?? '') ?? { width: 1, height: 1 };
  const shown = { ...look, shown: { ...look.shown, over: { kind: 'arc' as const, arc: draft } } };
  return (
    <div className="atlas-adjust-over">
      <div className="atlas-adjust-opening__title">{t('ringPanel.arcAdjust')}</div>
      <div className="atlas-adjust-over__stage">
        <div className="atlas-adjust-over__token">
          <TokenPortrait src={art} look={shown} alt="" fit="token" ghost depth />
          <OverflowEditor art={own ? { ...source, scale: own.box.width } : source} size={size} arc={draft} onChange={setDraft} />
        </div>
      </div>
      <div className="atlas-adjust-opening__actions">
        <Button variant="outline" size="sm" onClick={() => onDone(null)}>{t('common.cancel')}</Button>
        <Button variant="default" size="sm" onClick={() => onDone(draft)}>{t('common.save')}</Button>
      </div>
    </div>
  );
}
