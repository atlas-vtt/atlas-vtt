import { TokenSizeSelect } from './TokenSizeSelect';
import { CardFigure } from '../../../../ringPanel/CardFigure';
import { cssUrl } from '../../../../tokenLooks/portraitLayout';
import { keepsStoredArt, useCardRingDefaults, useOptionalApp } from '../../../../ringPanel/creatorCards';
import { cardFramed } from '../../../../ringPanel/cardFrame';
import { previewLookPatch } from '../../../../ringPanel/creatorLook';
import { CardArc } from '../../../../ringPanel/CardArc';
import { cardShownLook } from '../../../../ringPanel/cardShown';
import { artReach } from '../../../../ringPanel/overReach';
import { fitZoom } from '../../../../ringPanel/useEraserView';
import { arcOf } from '../../../../tokenLooks/overArc';
import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Check, Trash2, ZoomIn, ZoomOut } from 'lucide-react';
import { cn } from '../../../../../utils/cn';
import { Button } from '../../primitives/button';
import { Slider } from '../../primitives/slider';
import { LabelTooltip } from '../../primitives/tooltip';
import { Skeleton } from '../../primitives/Skeleton';
import { clampImagePosition, cropReset, renderedImageRect, zoomedTo, zoomMin } from './cropMath';
import type { ImageAspect } from './cropMath';
import type { ScaleDown } from '../../../../imageProcessing/imageJob';
import { ZOOM_MAX, ZOOM_STEP } from './types';
import type { CreatorMode, ImagePosition, TokenPreview, TokenPreviewPatch } from './types';
import { t } from '../../../../i18n';

interface TokenPreviewCardProps {
  preview: TokenPreview;
  mode: CreatorMode;
  /** The card's place in the stagger of cards entering together, or null to show it without the enter animation. */
  enterIndex?: number | null;
  /** Stable callbacks that take the preview's id, so an unchanged card never renders again. */
  onChange: (id: string, patch: TokenPreviewPatch) => void;
  onToggleSelected: (id: string) => void;
  /** Left out, the card cannot be taken out. */
  onRemove?: ((id: string) => void) | undefined;
  /** Its overflow area is being set, one card's at a time; `leaving`: the handles are away and it goes back to its place. */
  stage?: 'open' | 'leaving' | null;
  /** It grows out of the grid for that. */
  lifted?: boolean;
  onHandles?: (id: string, open: boolean) => void;
}

/** How much smaller a token whose art comes over its ring stands in its well (`--over` in `_card.scss`), so a drag moves the art as far as the hand. */
const OVER_VIEW = 0.58 / 0.88;
const WHEEL_ZOOM_SENSITIVITY = 0.0025;
const ENTER_STAGGER_CAP = 12;

/** Natural size of the image behind a URL, for aspect-aware drag limits. */
function useImageAspect(url: string, known?: ImageAspect): ImageAspect | null {
  const [aspect, setAspect] = useState<ImageAspect | null>(null);
  useEffect(() => {
    if (!url || known) return;
    let cancelled = false;
    const image = new Image();
    image.onload = () => { if (!cancelled) setAspect({ width: image.naturalWidth, height: image.naturalHeight }); };
    image.src = url;
    return () => { cancelled = true; };
  }, [url, known]);
  return known ?? aspect;
}

/**
 * Tracks the rendered width of the art well so fractional offsets map to pixels.
 * Takes the element itself: toggling the ring remounts the well, and an observer
 * left on the detached one would report 0 and pin the image in place.
 */
function useWellSize(element: HTMLDivElement | null): number {
  const [size, setSize] = useState(0);
  useEffect(() => {
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => { if (entry) setSize(entry.contentRect.width); });
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);
  return size;
}

function pixels(size: { width: number; height: number }): string {
  return `${size.width} × ${size.height}`;
}

/** A map that lost pixels in the conversion says so with its new size, since small labels may no longer be readable. */
function ScaledDownBadge({ scaledDown }: { scaledDown: ScaleDown }): React.JSX.Element {
  return (
    <LabelTooltip label={t('creator.scaledDown', { from: pixels(scaledDown.from) })}>
      <div className="atlas-token-card__badge">{pixels(scaledDown.to)} px</div>
    </LabelTooltip>
  );
}

/**
 * One preview in the grid. Tokens get a crop editor (drag to reposition, wheel
 * or slider to zoom, double-click to reset) with the image beyond the circle
 * dimmed rather than hidden; maps show whole. Positions are fractions of the
 * well so the export can reproduce the preview exactly. Memoized: a large
 * import changes a few cards at a time, and rendering every card for each
 * change made thousands of previews crawl.
 */
export const TokenPreviewCard = React.memo(function TokenPreviewCard({ preview, mode, enterIndex = 0, onChange: onChangePreview, onToggleSelected, onRemove, stage = null, lifted = false, onHandles }: TokenPreviewCardProps): React.JSX.Element {
  const onChange = (patch: TokenPreviewPatch): void => onChangePreview(preview.id, patch);
  // Decided once, at mount: switching it later would cut the enter animation short
  const [entrance] = useState(enterIndex);
  const nameLabelId = useId();
  const [artElement, setArtElement] = useState<HTMLDivElement | null>(null);
  const previewRef = useRef(preview);
  previewRef.current = preview;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const app = useOptionalApp();
  const isCropEditable = mode === 'token';
  const ringDefaults = useCardRingDefaults(app);
  const framed = isCropEditable && cardFramed(preview, ringDefaults);
  const aspect = useImageAspect(preview.previewUrl, preview.file ? preview.framing?.size : preview.storedArt?.size);
  const wellSize = useWellSize(artElement);

  const clampPosition = useCallback(
    (position: ImagePosition, scale: number): ImagePosition => clampImagePosition(position, scale, aspect, framed ? undefined : 'contain'),
    [aspect, framed],
  );

  useEffect(() => {
    // A saved crop can lie on a rounded edge. Only a user edit should move it.
    if (!isCropEditable || keepsStoredArt(previewRef.current, ringDefaults)) return;
    const { imagePosition, imageScale } = previewRef.current;
    const clamped = clampPosition(imagePosition, imageScale);
    if (clamped.x !== imagePosition.x || clamped.y !== imagePosition.y) onChangeRef.current({ imagePosition: clamped });
  }, [isCropEditable, preview.imageScale, clampPosition]);

  useEffect(() => {
    if (!artElement || !isCropEditable) return;
    const handleWheel = (e: WheelEvent): void => {
      e.preventDefault();
      if (artElement.querySelector('.atlas-eraser')) return;
      const next = previewRef.current.imageScale * Math.exp(-e.deltaY * WHEEL_ZOOM_SENSITIVITY);
      onChangeRef.current(zoomedTo(previewRef.current, framed, next));
    };
    artElement.addEventListener('wheel', handleWheel, { passive: false });
    return () => artElement.removeEventListener('wheel', handleWheel);
  }, [artElement, isCropEditable, framed]);

  const over = framed && app && aspect ? arcOf(preview.look?.over) : null;
  // Which part comes over the ring is chosen with the handles out, and the token seen as it will be with them away.
  const arcOpen = stage === 'open' && over !== null;
  const setArcOpen = (open: boolean): void => onHandles?.(preview.id, open);
  // Its art put back inside the ring, by the ring sidebar or with the ring itself, there is no area left to set.
  const [erasing, setErasing] = useState(false);
  const nothingToSet = stage === 'open' && !over;
  useEffect(() => { if (nothingToSet) onHandles?.(preview.id, false); }, [nothingToSet, onHandles, preview.id]);
  const setScale = (scale: number): void => onChange(zoomedTo(preview, framed, scale));
  const leastZoom = zoomMin(preview, framed);
  const initialCrop = cropReset(preview, framed);
  const resetCrop = (): void => onChange(initialCrop);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const target = e.currentTarget;
    const startPosition = preview.imagePosition;
    const size = (target.getBoundingClientRect().width || 1) * (over ? OVER_VIEW : 1);
    // With the handles out the token is seen as small as its art needs to be seen whole.
    const seen = (): number => (arcOpen && aspect ? fitZoom(artReach(cardShownLook(previewRef.current, ringDefaults, aspect).art, aspect)) : 1);
    target.setPointerCapture(e.pointerId);
    target.classList.add('atlas-dragging');

    const handleMove = (move: PointerEvent): void => {
      const next = {
        x: startPosition.x + (move.clientX - e.clientX) / (size * seen()),
        y: startPosition.y + (move.clientY - e.clientY) / (size * seen()),
      };
      onChange({ imagePosition: clampPosition(next, previewRef.current.imageScale) });
    };
    const handleUp = (): void => {
      target.classList.remove('atlas-dragging');
      target.removeEventListener('pointermove', handleMove);
      target.removeEventListener('pointerup', handleUp);
      target.removeEventListener('pointercancel', handleUp);
    };
    target.addEventListener('pointermove', handleMove);
    target.addEventListener('pointerup', handleUp);
    target.addEventListener('pointercancel', handleUp);
  };

  const placement: React.CSSProperties = isCropEditable
    ? {
        backgroundSize: !framed && !aspect ? 'contain' : `${renderedImageRect(preview.imageScale, preview.imagePosition, aspect, framed ? undefined : 'contain').width * 100}%`,
        backgroundPosition: `calc(50% + ${preview.imagePosition.x * wellSize}px) calc(50% + ${preview.imagePosition.y * wellSize}px)`,
      }
    : { backgroundSize: 'contain', backgroundPosition: 'center' };
  // A token's card draws its art through its look (`CardFigure`); the layer under it only takes the drag and the wheel.
  const drawsLook = isCropEditable && app !== null;
  const imageStyle: React.CSSProperties = preview.previewUrl && !drawsLook ? { backgroundImage: cssUrl(preview.previewUrl), ...placement } : {};

  const zoomPercent = Math.round(preview.imageScale * 100);

  const art = (
    <div
      ref={setArtElement}
      className="atlas-token-card__art"
      onDoubleClick={isCropEditable ? resetCrop : undefined}
    >
      <div
        className="atlas-token-card__image"
        style={imageStyle}
        onPointerDown={isCropEditable ? handlePointerDown : undefined}
      />
      {/* The card never shows the upload itself: its place is held until the converted image is there. */}
      {preview.isOptimizing && <Skeleton className="atlas-token-card__pending" live />}
      {preview.refused !== undefined && <p className="atlas-token-card__refused" role="alert">{preview.refused}</p>}
      {drawsLook && aspect && !preview.isOptimizing && preview.refused === undefined && <CardFigure app={app} preview={preview} size={aspect} lean={!arcOpen} sharp={stage !== null} />}
      {drawsLook && aspect && <CardArc size={aspect} preview={preview} arc={over} framed={framed} open={arcOpen} onOpen={setArcOpen} onChange={(change) => onChange(previewLookPatch(preview, change))} onErasing={setErasing} />}

      <LabelTooltip label={t('creator.select', { name: preview.name })}>
        <button
          type="button"
          className={cn('atlas-token-card__check', preview.isSelected && 'atlas-checked')}
          role="checkbox"
          aria-checked={preview.isSelected}
          onClick={(e) => { e.stopPropagation(); onToggleSelected(preview.id); }}
        >
          <Check />
        </button>
      </LabelTooltip>
      {onRemove && <LabelTooltip label={t('common.remove')}>
        <Button
          variant="ghost"
          size="icon"
          className="atlas-token-card__remove"
          onClick={(e) => { e.stopPropagation(); onRemove(preview.id); }}
        >
          <Trash2 />
        </Button>
      </LabelTooltip>}

      {mode === 'map' && preview.scaledDown && <ScaledDownBadge scaledDown={preview.scaledDown} />}
    </div>
  );

  return (
    <div
      className={cn('atlas-token-card', `atlas-token-card--${mode}`, preview.isSelected && 'atlas-selected', !framed && 'atlas-token-card--unframed', over && 'atlas-token-card--over', arcOpen && 'atlas-token-card--arc', lifted && stage !== null && 'atlas-token-card--staged', entrance === null && 'atlas-token-card--settled')}
      style={{ '--atlas-enter-index': Math.min(entrance ?? 0, ENTER_STAGGER_CAP) } as React.CSSProperties}
      onKeyDown={arcOpen ? (e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        setArcOpen(false);
      } : undefined}
    >
      {isCropEditable ? <LabelTooltip label={t(erasing ? 'ringPanel.eraseHint' : 'creator.cropHint')}>{art}</LabelTooltip> : art}

      <span id={nameLabelId} hidden>{t(`creator.${mode}.name`)}</span>
      <input
        type="text"
        value={preview.name}
        onChange={(e) => onChange({ name: e.target.value })}
        className="atlas-token-card__name"
        placeholder={t(`creator.${mode}.name`)}
        spellCheck={false}
        aria-labelledby={nameLabelId}
      />

      {preview.tags && preview.tags.length > 0 && <div className="atlas-token-card__tags">{preview.tags.join(' · ')}</div>}
      {mode === 'token' && <TokenSizeSelect className="atlas-setting-dropdown" value={preview.size} onChange={size => onChange({ size })} />}
      {isCropEditable && (
        <div className="atlas-token-card__zoom">
          <LabelTooltip label={t('creator.zoomOut')}>
            <Button variant="ghost" size="icon" className="atlas-token-card__zoom-btn" onClick={() => setScale(preview.imageScale - ZOOM_STEP)} disabled={preview.imageScale <= leastZoom}>
              <ZoomOut />
            </Button>
          </LabelTooltip>
          <LabelTooltip label={t('creator.zoom')}>
            <Slider
              value={[preview.imageScale]}
              min={leastZoom}
              max={ZOOM_MAX}
              step={0.01}
              onValueChange={(v) => setScale(v[0] ?? preview.imageScale)}
            />
          </LabelTooltip>
          <LabelTooltip label={t('creator.zoomIn')}>
            <Button variant="ghost" size="icon" className="atlas-token-card__zoom-btn" onClick={() => setScale(preview.imageScale + ZOOM_STEP)} disabled={preview.imageScale >= ZOOM_MAX}>
              <ZoomIn />
            </Button>
          </LabelTooltip>
          <LabelTooltip label={t('creator.resetZoom', { percent: Math.round(initialCrop.imageScale * 100) })}>
            <button
              type="button"
              className="atlas-token-card__zoom-value"
              onClick={() => setScale(initialCrop.imageScale)}
            >
              {zoomPercent}%
            </button>
          </LabelTooltip>
        </div>
      )}
    </div>
  );
});
