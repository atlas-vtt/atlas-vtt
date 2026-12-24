import React, { useState } from 'react';
import { Button } from '../packages/components/primitives/button';
import { TokenPortrait } from '../packages/components/shared/TokenPortrait';
import type { OverArc } from '../tokenLooks/overArc';
import type { PortraitLook } from '../tokenLooks/portraitLayout';
import { t } from '../i18n';
import { OverArcHandles } from './OverArcHandles';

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
  const shown = { ...look, shown: { ...look.shown, over: { kind: 'arc' as const, arc: draft } } };
  return (
    <div className="atlas-adjust-over">
      <div className="atlas-adjust-opening__title">{t('ringPanel.arcAdjust')}</div>
      <div className="atlas-adjust-over__stage">
        <div className="atlas-adjust-over__token">
          <TokenPortrait src={art} look={shown} alt="" fit="token" ghost />
          <OverArcHandles arc={draft} onChange={setDraft} />
        </div>
      </div>
      <div className="atlas-adjust-opening__actions">
        <Button variant="outline" size="sm" onClick={() => onDone(null)}>{t('common.cancel')}</Button>
        <Button variant="default" size="sm" onClick={() => onDone(draft)}>{t('common.save')}</Button>
      </div>
    </div>
  );
}
