import React, { useEffect, useRef, useState } from 'react';
import { Eraser, RotateCcw, Undo2 } from 'lucide-react';
import { t } from '../i18n';
import { MAX_ERASURE_VALUES } from '../online/protocol/erasures';
import { Button } from '../packages/components/primitives/button';
import { Slider } from '../packages/components/primitives/slider';
import { LabelTooltip } from '../packages/components/primitives/tooltip';
import type { OverArc } from '../tokenLooks/overArc';
import type { ShownArt } from '../tokenLooks/shownLook';
import { EraserSurface } from './EraserSurface';
import { OverArcHandles } from './OverArcHandles';
import { useEraserView } from './useEraserView';

interface EditorProps {
  arc: OverArc;
  art: ShownArt;
  onChange: (arc: OverArc) => void;
  /** Hears whether the eraser is on: the pointer does other things then than on the card, which says so. */
  onErasing?: ((erasing: boolean) => void) | undefined;
}

export function OverflowEditor({ arc, art, onChange, onErasing }: EditorProps): React.JSX.Element {
  const token = useRef<HTMLDivElement>(null);
  const [erasing, setErasing] = useState(false);
  const [diameter, setDiameter] = useState(10);
  const viewer = useEraserView(token, erasing);
  useEffect(() => {
    if (!erasing) return undefined;
    onErasing?.(true);
    return () => onErasing?.(false);
  }, [erasing, onErasing]);
  const room = (arc.erasures ?? []).reduce((left, stroke) => left - stroke.length, MAX_ERASURE_VALUES);
  const clear = (undo: boolean): void => {
    const { at, width, erasures } = arc;
    onChange(undo && erasures && erasures.length > 1 ? { at, width, erasures: erasures.slice(0, -1) } : { at, width });
  };
  return (
    <>
      {erasing ? <EraserSurface token={token} arc={arc} art={art} onChange={onChange} diameter={diameter} room={room} viewer={viewer} /> : <OverArcHandles arc={arc} onChange={onChange} />}
      {erasing && room < 3 && <div role="status" className="atlas-eraser__limit">{t('ringPanel.eraseLimit')}</div>}
      <div className="atlas-eraser-tools" onDoubleClick={event => event.stopPropagation()}>
        <LabelTooltip label={t('ringPanel.erase')}>
          <Button size="icon" variant="ghost" aria-pressed={erasing} onClick={() => setErasing(!erasing)}><Eraser /></Button>
        </LabelTooltip>
        {erasing && <>
          <LabelTooltip label={t('fog.brushSize')}>
            <Slider min={2} max={30} value={[diameter]} thumbLabels={[t('fog.brushSize')]} onValueChange={([value]) => setDiameter(value ?? diameter)} />
          </LabelTooltip>
          <LabelTooltip label={t('ringPanel.undoErase')}>
            <Button size="icon" variant="ghost" disabled={!arc.erasures?.length} onClick={() => clear(true)}><Undo2 /></Button>
          </LabelTooltip>
          <LabelTooltip label={t('ringPanel.restoreOverflow')}>
            <Button size="icon" variant="ghost" disabled={!arc.erasures?.length} onClick={() => clear(false)}><RotateCcw /></Button>
          </LabelTooltip>
          <LabelTooltip label={t('creator.resetZoom', { percent: 100 })}>
            <Button size="sm" variant="ghost" className="atlas-eraser-tools__zoom" onClick={viewer.reset}>{`${Math.round(viewer.view.zoom * 100)}%`}</Button>
          </LabelTooltip>
        </>}
      </div>
    </>
  );
}
