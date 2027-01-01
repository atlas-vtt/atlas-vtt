import React, { useEffect, useRef, useState } from 'react';
import { Eraser, Redo2, RotateCcw, Undo2 } from 'lucide-react';
import { t } from '../i18n';
import { useHotkeyLabels } from '../keyboard/useMapHotkeys';
import { MAX_ERASURE_VALUES } from '../online/protocol/erasures';
import { Button } from '../packages/components/primitives/button';
import { Slider } from '../packages/components/primitives/slider';
import { LabelTooltip } from '../packages/components/primitives/tooltip';
import type { OverArc } from '../tokenLooks/overArc';
import type { ShownArt } from '../tokenLooks/shownLook';
import { EraserSurface } from './EraserSurface';
import { OverArcHandles } from './OverArcHandles';
import { artReach, overReach } from './overReach';
import { useArcHistory } from './useArcHistory';
import { useEraserView } from './useEraserView';

interface EditorProps {
  arc: OverArc;
  art: ShownArt;
  /** The art's proportions. */
  size: { readonly width: number; readonly height: number };
  onChange: (arc: OverArc) => void;
  /** Hears whether the eraser is on: the pointer does other things then than on the card, which says so. */
  onErasing?: ((erasing: boolean) => void) | undefined;
}

export function OverflowEditor({ arc, art, size, onChange, onErasing }: EditorProps): React.JSX.Element {
  const token = useRef<HTMLDivElement>(null);
  const [erasing, setErasing] = useState(false);
  const [diameter, setDiameter] = useState(10);
  useEffect(() => {
    if (!erasing) return undefined;
    onErasing?.(true);
    return () => onErasing?.(false);
  }, [erasing, onErasing]);
  const room = (arc.erasures ?? []).reduce((left, stroke) => left - stroke.length, MAX_ERASURE_VALUES);
  const bar = useRef<HTMLDivElement>(null);
  // The handles show the art all round, faint where the ring cuts it; the eraser has only what comes over the ring.
  const viewer = useEraserView(bar, erasing, erasing ? overReach(art, size, arc) : artReach(art, size));
  const keyOf = useHotkeyLabels();
  const history = useArcHistory(bar, arc, onChange);
  const restore = (): void => {
    history.begin();
    history.change({ at: arc.at, width: arc.width });
  };
  return (
    <>
      {erasing ? <EraserSurface token={token} arc={arc} art={art} onBegin={history.begin} onChange={history.change} diameter={diameter} room={room} viewer={viewer} /> : <OverArcHandles arc={arc} onBegin={history.begin} onChange={history.change} />}
      {erasing && room < 3 && <div role="status" className="atlas-eraser__limit">{t('ringPanel.eraseLimit')}</div>}
      <div ref={bar} className="atlas-eraser-tools" onDoubleClick={event => event.stopPropagation()}>
        <LabelTooltip label={t('ringPanel.erase')}>
          <Button size="icon" variant="ghost" aria-pressed={erasing} onClick={() => setErasing(!erasing)}><Eraser /></Button>
        </LabelTooltip>
        {erasing && <>
          <LabelTooltip label={t('fog.brushSize')}>
            <Slider min={2} max={30} value={[diameter]} thumbLabels={[t('fog.brushSize')]} onValueChange={([value]) => setDiameter(value ?? diameter)} />
          </LabelTooltip>
          <LabelTooltip label={t('history.undo')} shortcut={keyOf('undo')}>
            <Button size="icon" variant="ghost" disabled={!history.canUndo} onClick={history.undo}><Undo2 /></Button>
          </LabelTooltip>
          <LabelTooltip label={t('history.redo')} shortcut={keyOf('redo')}>
            <Button size="icon" variant="ghost" disabled={!history.canRedo} onClick={history.redo}><Redo2 /></Button>
          </LabelTooltip>
          <LabelTooltip label={t('ringPanel.restoreOverflow')}>
            <Button size="icon" variant="ghost" disabled={!arc.erasures?.length} onClick={restore}><RotateCcw /></Button>
          </LabelTooltip>
          <LabelTooltip label={t('creator.resetZoom', { percent: Math.round(viewer.whole * 100) })}>
            <Button size="sm" variant="ghost" className="atlas-eraser-tools__zoom" onClick={viewer.reset}>{`${Math.round(viewer.view.zoom * 100)}%`}</Button>
          </LabelTooltip>
        </>}
      </div>
    </>
  );
}
