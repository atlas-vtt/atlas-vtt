import React, { useRef, useState } from 'react';
import { Eraser, RotateCcw, Undo2 } from 'lucide-react';
import { t } from '../i18n';
import { ART_UNITS, MAX_ERASURE_VALUES } from '../online/protocol/erasures';
import { Button } from '../packages/components/primitives/button';
import { Slider } from '../packages/components/primitives/slider';
import { LabelTooltip } from '../packages/components/primitives/tooltip';
import type { OverArc } from '../tokenLooks/overArc';
import type { ShownArt } from '../tokenLooks/shownLook';
import { OverArcHandles } from './OverArcHandles';

interface EditorProps {
  arc: OverArc;
  art: ShownArt;
  onChange: (arc: OverArc) => void;
}

interface Drag {
  id: number;
  before: OverArc;
  stroke: number[];
  left: number;
}

function EraserSurface({ art, arc, onChange, diameter }: EditorProps & { diameter: number }): React.JSX.Element {
  const drag = useRef<Drag | null>(null);
  const token = useRef<HTMLDivElement>(null);
  const [cursor, setCursor] = useState<{ left: string; top: string } | null>(null);

  const room = (arc.erasures ?? []).reduce((left, stroke) => left - stroke.length, MAX_ERASURE_VALUES);
  const paint = (event: React.PointerEvent): void => {
    const box = token.current?.getBoundingClientRect();
    if (!box?.width) return;
    const x = (event.clientX - box.left) / box.width;
    const y = (event.clientY - box.top) / box.height;
    setCursor({ left: `${100 * x}%`, top: `${100 * y}%` });
    const active = drag.current;
    if (!active || active.id !== event.pointerId) return;
    const { before, stroke, left } = active;
    const u = Math.round(((x - 0.5 - art.x) * ART_UNITS) / art.scale);
    const v = Math.round(((y - 0.5 - art.y) * ART_UNITS) / art.scale);
    if (stroke.length + 2 > left || Math.max(Math.abs(u), Math.abs(v)) > ART_UNITS) return;
    if (stroke.length > 1 && Math.hypot(u - stroke.at(-2)!, v - stroke.at(-1)!) < stroke[0]! / 8) return;
    stroke.push(u, v);
    onChange({ ...before, erasures: [...(before.erasures ?? []), [...stroke]] });
  };

  const start = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0 || drag.current) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const radius = Math.round((diameter * ART_UNITS) / (200 * art.scale));
    drag.current = { id: event.pointerId, before: arc, stroke: [radius], left: room };
    paint(event);
  };

  const end = (event: React.PointerEvent): void => {
    if (drag.current?.id !== event.pointerId) return;
    if (event.type === 'pointerup') paint(event);
    if (event.type === 'pointercancel') onChange(drag.current.before);
    drag.current = null;
  };

  return (
    <div ref={token} className="atlas-eraser" onDoubleClick={event => event.stopPropagation()}>
      <div className="atlas-eraser__surface" onPointerDown={start} onPointerMove={paint} onPointerUp={end}
        onLostPointerCapture={end} onPointerCancel={end} onPointerLeave={() => setCursor(null)} />
      {room < 3 && <div role="status" className="atlas-eraser__limit">{t('ringPanel.eraseLimit')}</div>}
      {cursor && <div className="atlas-eraser__brush" style={{ ...cursor, width: `${diameter}%` }} />}
    </div>
  );
}

export function OverflowEditor(props: EditorProps): React.JSX.Element {
  const { arc, onChange } = props;
  const [erasing, setErasing] = useState(false);
  const [diameter, setDiameter] = useState(10);
  const clear = (undo: boolean): void => {
    const { at, width, erasures } = arc;
    onChange(undo && erasures && erasures.length > 1 ? { at, width, erasures: erasures.slice(0, -1) } : { at, width });
  };
  return (
    <>
      {erasing ? <EraserSurface {...props} diameter={diameter} /> : <OverArcHandles arc={arc} onChange={onChange} />}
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
        </>}
      </div>
    </>
  );
}
