import React, { useId } from 'react';
import { Minus, Plus, RotateCcw } from 'lucide-react';
import { Button } from '../../primitives/button';
import { Slider } from '../../primitives/slider';
import { LabelTooltip } from '../../primitives/tooltip';
import { TokenSizeSelect } from './TokenSizeSelect';
import { cropReset, zoomedTo, zoomRange } from './cropMath';
import { ZOOM_MAX, ZOOM_MIN, ZOOM_STEP, type TokenPreview } from './types';
import type { TokenPreviewsApi } from './useTokenPreviews';
import { t } from '../../../../i18n';

/** What every one of `values` is, or null where they differ or there are none. */
function shared(values: readonly number[]): number | null {
  const [first] = values;
  return first !== undefined && values.every((value) => value === first) ? first : null;
}

/** Size and zoom of the selected tokens: they show what the cards have, and a change goes to all of them. */
export function SelectedCrop({ chosen, previews }: { chosen: readonly TokenPreview[]; previews: TokenPreviewsApi }): React.JSX.Element {
  const zoomLabelId = useId();
  const sizeLabelId = useId();
  const off = chosen.length === 0;
  const size = off ? 1 : shared(chosen.map((preview) => preview.size ?? 1));
  // Cards that differ are zoomed from the first one's place on.
  const scale = chosen[0]?.imageScale ?? 1;
  const mixed = !off && shared(chosen.map((preview) => preview.imageScale)) === null;
  const said = (value: number): string => (mixed ? t('ringPanel.mixed') : `${Math.round(value * 100)}%`);
  const ranges = chosen.map((preview) => zoomRange(preview, previews.framed(preview)));
  const min = Math.min(ZOOM_MIN, ...ranges.map((range) => range.min));
  const max = Math.max(ZOOM_MAX, ...ranges.map((range) => range.max));
  const zoom = (next: number): void => previews.updateSelected((preview) => zoomedTo(preview, previews.framed(preview), next));
  const reset = (): void => { for (const preview of chosen) previews.update(preview.id, cropReset(preview, previews.framed(preview))); };

  return (
    <>
      <div className="atlas-token-creator__field">
        <div id={sizeLabelId} className="atlas-token-creator__label">{t('creator.size')}</div>
        <TokenSizeSelect className="atlas-setting-dropdown" labelledBy={sizeLabelId} value={size} disabled={off} onChange={(next) => previews.updateSelected({ size: next })} />
      </div>
      <div className="atlas-token-creator__field">
        <div className="atlas-token-creator__label">
          <span id={zoomLabelId}>{t('creator.zoom')}</span>
          <span className="atlas-token-creator__value">{said(scale)}</span>
          <Button variant="ghost" size="sm" className="atlas-token-creator__reset" disabled={off} onClick={reset}>
            <RotateCcw />
            <span>{t('creator.resetCrop')}</span>
          </Button>
        </div>
        <div className="atlas-token-creator__slider-row">
          <LabelTooltip label={t('creator.zoomOutSelected')}>
            <Button variant="ghost" size="icon" className="atlas-collection-header-btn" onClick={() => zoom(scale - ZOOM_STEP)} disabled={off || scale <= min}>
              <Minus />
            </Button>
          </LabelTooltip>
          <Slider value={[scale]} min={min} max={max} step={0.01} disabled={off} onValueChange={(v) => zoom(v[0] ?? scale)} aria-labelledby={zoomLabelId} getValueText={said} />
          <LabelTooltip label={t('creator.zoomInSelected')}>
            <Button variant="ghost" size="icon" className="atlas-collection-header-btn" onClick={() => zoom(scale + ZOOM_STEP)} disabled={off || scale >= max}>
              <Plus />
            </Button>
          </LabelTooltip>
        </div>
      </div>
    </>
  );
}
