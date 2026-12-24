import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { SunMoon } from 'lucide-react';
import { useStore } from 'zustand';
import { layerOverridesOf } from '../../book/pdfCoverReuse';
import { t } from '../../i18n';
import { DEFAULT_CUSTOM_CROP, isCropActive, MAX_CUSTOM_INSET, type PageCropMode } from '../../read/pageCrop';
import type { PageTone } from '../../read/readerTypes';
import type { PdfLayer } from '../../source/pdfTypes';
import { Button, LabelTooltip, SegmentedControl, SliderRow, ToggleSwitch } from '../common/primitives';
import type { SegmentedOption } from '../kit/SegmentedControl';
import { useBookSession, usePanel } from '../panel/PanelContext';
import { cachedAutoCrop } from './useBookCrop';

const POPOVER_WIDTH = 256;
const EDGE = 8;
const BOUNDS = '.asi-screen-book, .asi-scan';
const NO_LAYERS: readonly PdfLayer[] = [];
const MAX_PERCENT = Math.round(MAX_CUSTOM_INSET * 100);
const percent = (value: number): string => `${value}%`;

/** Keeps the display popover inside the book's panel, DM screen box, or popout window. */
function usePopoverRoom(root: RefObject<HTMLElement | null>, open: boolean): void {
  useLayoutEffect(() => {
    const element = root.current;
    const view = element?.ownerDocument.defaultView;
    // Prefer the outer panel/screen box: `.asi-reader` uses `display: contents` in panels and reports 0x0.
    const bounds = element?.closest<HTMLElement>(BOUNDS) ?? element?.closest<HTMLElement>('.asi-reader');
    if (!open || !element || !view || !bounds) return undefined;
    const fit = (): void => {
      const anchor = element.getBoundingClientRect();
      const room = bounds.getBoundingClientRect();
      if (anchor.width === 0 || room.width === 0) return;
      const width = Math.min(POPOVER_WIDTH, Math.max(180, room.width - 2 * EDGE));
      const start = Math.max(room.left + EDGE, Math.min(anchor.right - width, room.right - EDGE - width));
      element.style.setProperty('--asi-display-width', `${Math.round(width)}px`);
      element.style.setProperty('--asi-display-shift', `${Math.round(start - anchor.left)}px`);
      element.style.setProperty('--asi-display-room', `${Math.max(120, Math.round(room.bottom - anchor.bottom - 2 * EDGE))}px`);
    };
    fit();
    if (!('ResizeObserver' in view)) return undefined;
    const resized = new view.ResizeObserver(fit);
    resized.observe(element);
    resized.observe(bounds);
    return () => resized.disconnect();
  }, [root, open]);
}

function toneOptions(): readonly SegmentedOption<PageTone>[] {
  return [
    { value: 'paper', label: t('reader.display.tone.paper') },
    { value: 'sepia', label: t('reader.display.tone.sepia') },
    { value: 'dark', label: t('reader.display.tone.dark') },
  ];
}

function marginOptions(): readonly SegmentedOption<PageCropMode>[] {
  return [
    { value: 'off', label: t('reader.display.margins.off') },
    { value: 'auto', label: t('reader.display.margins.auto') },
    { value: 'custom', label: t('reader.display.margins.custom') },
  ];
}

type Pairing = 'alone' | 'together';

/** The pages as they pair up, which no reader's name for it tells as plainly: numbers read alike in every language. */
function pairingOptions(): readonly SegmentedOption<Pairing>[] {
  return [
    { value: 'alone', label: '1 | 2–3', spoken: t('reader.display.pairing.alone') },
    { value: 'together', label: '1–2 | 3–4', spoken: t('reader.display.pairing.together') },
  ];
}

function clampPercent(value: number): number {
  return Math.min(MAX_CUSTOM_INSET, Math.max(0, Math.round(value * 100) / 100));
}

/**
 * Quiet icon-only button in the reader's bar opening a compact popover for per-book reading tone
 * (Original / Sepia / Dark), margin cropping (Full / Auto / Custom), how the pages pair up in two pages, and per-layer
 * visibility toggles.
 */
export function PageDisplayMenu(): React.JSX.Element {
  const job = useBookSession();
  const { keys } = usePanel();
  const tone = useStore(job.reader.store, (record) => record.tone ?? 'paper');
  const crop = useStore(job.reader.store, (record) => record.crop);
  const pairing = useStore(job.reader.store, (record): Pairing => (record.firstPagePaired ? 'together' : 'alone'));
  const cropMode: PageCropMode = crop?.mode ?? 'off';
  const customX = crop?.mode === 'custom' ? crop.x : DEFAULT_CUSTOM_CROP.x;
  const customY = crop?.mode === 'custom' ? crop.y : DEFAULT_CUSTOM_CROP.y;
  const lastCustom = useRef<{ x: number; y: number }>({ x: customX, y: customY });
  if (crop?.mode === 'custom') lastCustom.current = { x: crop.x, y: crop.y };
  const [open, setOpen] = useState(false);
  const [layers, setLayers] = useState<readonly PdfLayer[]>(NO_LAYERS);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const dialogId = useId();
  const baseId = useId();
  usePopoverRoom(root, open);

  const close = useCallback((): void => {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => (open ? keys.useEscape(() => {
    close();
    return true;
  }) : undefined), [keys, open, close]);

  useEffect(() => {
    const doc = root.current?.ownerDocument;
    if (!open || !doc) return undefined;
    const away = (event: PointerEvent): void => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    doc.addEventListener('pointerdown', away);
    return () => doc.removeEventListener('pointerdown', away);
  }, [open]);

  useEffect(() => {
    if (!open || !job.document.layers) return undefined;
    let live = true;
    job.document.layers().then((found) => {
      if (live) setLayers(found);
    }, () => {
      if (live) setLayers(NO_LAYERS);
    });
    return () => {
      live = false;
    };
  }, [open, job]);

  const setMarginMode = useCallback((mode: PageCropMode): void => {
    if (mode === 'off') {
      job.reader.edit({ type: 'crop', crop: { mode: 'off' } });
      return;
    }
    if (mode === 'auto') {
      job.reader.edit({ type: 'crop', crop: { mode: 'auto' } });
      return;
    }
    const auto = cropMode === 'auto' ? cachedAutoCrop(job.document) : null;
    const seed = auto && isCropActive(auto)
      ? { x: clampPercent((auto.left + auto.right) / 2), y: clampPercent((auto.top + auto.bottom) / 2) }
      : lastCustom.current;
    job.reader.edit({ type: 'crop', crop: { mode: 'custom', x: seed.x, y: seed.y } });
  }, [job, cropMode]);

  const toggleLayer = useCallback((layer: PdfLayer): void => {
    if (!job.document.setLayerVisible) return;
    void job.document.setLayerVisible(layer.index, !layer.visible).then((updated) => {
      setLayers(updated);
      job.reader.edit({ type: 'layers', layers: layerOverridesOf(updated) });
    }, () => undefined);
  }, [job]);

  const resetLayers = useCallback((): void => {
    if (!job.document.applyLayerOverrides) return;
    void job.document.applyLayerOverrides({}).then((updated) => {
      setLayers(updated);
      job.reader.edit({ type: 'layers', layers: {} });
    }, () => undefined);
  }, [job]);

  const modifiedLayers = layers.some((layer) => layer.visible !== layer.defaultVisible);
  const label = t('reader.display.label');

  return (
    <div
      ref={root}
      className="asi-page-display"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !open) return;
        event.preventDefault();
        event.stopPropagation();
        close();
      }}
    >
      <LabelTooltip label={label}>
        <Button
          ref={trigger}
          type="button"
          variant="ghost"
          size="icon"
          className="asi-page-display__button"
          aria-label={label}
          aria-expanded={open}
          aria-haspopup="dialog"
          aria-controls={open ? dialogId : undefined}
          onClick={() => setOpen((was) => !was)}
        >
          <SunMoon aria-hidden />
        </Button>
      </LabelTooltip>
      {open && (
        <div id={dialogId} className="asi-page-display__popover" role="dialog" aria-label={label}>
          <div className="asi-page-display__section">
            <span className="asi-page-display__heading">{t('reader.display.tone')}</span>
            <SegmentedControl
              compact
              value={tone}
              options={toneOptions()}
              onChange={(next) => job.reader.edit({ type: 'tone', tone: next })}
              ariaLabel={t('reader.display.tone')}
            />
          </div>
          <div className="asi-page-display__section">
            <span className="asi-page-display__heading">{t('reader.display.margins')}</span>
            <SegmentedControl
              compact
              value={cropMode}
              options={marginOptions()}
              onChange={setMarginMode}
              ariaLabel={t('reader.display.margins')}
            />
            {cropMode === 'custom' && (
              <div className="asi-page-display__sliders">
                <SliderRow
                  label={t('reader.display.margins.sides')}
                  value={Math.round(customX * 100)}
                  min={0}
                  max={MAX_PERCENT}
                  format={percent}
                  onChange={(value) => job.reader.edit({ type: 'crop', crop: { mode: 'custom', x: value / 100, y: customY } })}
                />
                <SliderRow
                  label={t('reader.display.margins.vertical')}
                  value={Math.round(customY * 100)}
                  min={0}
                  max={MAX_PERCENT}
                  format={percent}
                  onChange={(value) => job.reader.edit({ type: 'crop', crop: { mode: 'custom', x: customX, y: value / 100 } })}
                />
              </div>
            )}
          </div>
          <div className="asi-page-display__section">
            <span className="asi-page-display__heading">{t('book.layout.spread')}</span>
            <SegmentedControl
              compact
              value={pairing}
              options={pairingOptions()}
              onChange={(next) => job.reader.edit({ type: 'firstPagePaired', firstPagePaired: next === 'together' })}
              ariaLabel={t('book.layout.spread')}
            />
          </div>
          {layers.length > 0 && (
            <div className="asi-page-display__section asi-page-display__section--layers">
              <div className="asi-page-display__head">
                <span className="asi-page-display__heading">{t('reader.display.layers')}</span>
                {modifiedLayers && (
                  <Button type="button" variant="ghost" size="sm" className="asi-page-display__reset" onClick={resetLayers}>
                    {t('reader.display.layersReset')}
                  </Button>
                )}
              </div>
              <ul className="asi-page-display__layers" aria-label={t('reader.display.layers')}>
                {layers.map((layer) => {
                  const rowId = `${baseId}-layer-${layer.index}`;
                  return (
                    <li key={layer.index} className="asi-page-display__switch">
                      <span id={rowId} className="asi-page-display__switch-name" title={layer.name} onClick={() => toggleLayer(layer)}>
                        {layer.name}
                      </span>
                      <ToggleSwitch size="s" value={layer.visible} labelledBy={rowId} onChange={() => toggleLayer(layer)} />
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
