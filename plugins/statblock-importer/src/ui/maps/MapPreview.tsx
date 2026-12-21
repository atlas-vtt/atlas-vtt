import React, { useLayoutEffect, useRef } from 'react';
import { RotateCcw, RotateCw } from 'lucide-react';
import { t } from '../../i18n';
import { Button, LabelTooltip } from '../common/primitives';
import { Skeleton } from '../kit/Skeleton';
import type { QuarterTurns } from '../show/captureImage';

interface MapPreviewProps {
  readonly source: OffscreenCanvas | null;
  readonly loading: boolean;
  readonly rotation: QuarterTurns;
  readonly disabled: boolean;
  readonly onRotate: (step: 1 | -1) => void;
}

/**
 * Live preview of the selected/stitched map above the confirmation form, with 90° left/right rotation controls so
 * sideways-printed RPG maps can be turned upright before saving.
 */
export function MapPreview({ source, loading, rotation, disabled, onRotate }: MapPreviewProps): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !source || source.width === 0 || source.height === 0) return;
    const swapped = rotation === 90 || rotation === 270;
    const width = swapped ? source.height : source.width;
    const height = swapped ? source.width : source.height;
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) return;
    context.save();
    context.clearRect(0, 0, width, height);
    context.translate(width / 2, height / 2);
    context.rotate((rotation * Math.PI) / 180);
    context.drawImage(source, -source.width / 2, -source.height / 2);
    context.restore();
  }, [source, rotation]);

  const leftLabel = t('reader.map.rotateLeft');
  const rightLabel = t('reader.map.rotateRight');

  return (
    <div className="asi-map-confirm__preview-block">
      <div className="asi-map-confirm__preview" role="img" aria-label={t('reader.map.preview')} data-rotation={rotation}>
        {source ? (
          <canvas ref={canvasRef} className="asi-map-confirm__canvas" />
        ) : (
          loading && <Skeleton className="asi-map-confirm__skeleton" live />
        )}
      </div>
      <div className="asi-map-confirm__rotate">
        <LabelTooltip label={leftLabel}>
          <Button type="button" variant="ghost" size="icon" aria-label={leftLabel} disabled={disabled} onClick={() => onRotate(-1)}>
            <RotateCcw aria-hidden />
          </Button>
        </LabelTooltip>
        <span className="asi-map-confirm__angle" aria-live="polite">{rotation}°</span>
        <LabelTooltip label={rightLabel}>
          <Button type="button" variant="ghost" size="icon" aria-label={rightLabel} disabled={disabled} onClick={() => onRotate(1)}>
            <RotateCw aria-hidden />
          </Button>
        </LabelTooltip>
      </div>
    </div>
  );
}
