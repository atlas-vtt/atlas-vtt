import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Atlas } from '../../atlas/atlas';
import { collectionsOf, type CollectionSummary } from '../../atlas/atlasLibrary';
import type { CreatedMap } from '../../atlas/atlasMaps';
import type { Rect } from '../../geometry/rect';
import { t } from '../../i18n';
import { viewOf, viewSlots } from '../../read/spreads';
import { bookTag } from '../../scanJob/book/bookTag';
import { showNotice, showUndoNotice } from '../notice/notices';
import { useAtlas, useBookName, useBookSession, usePageCount, usePanel } from '../panel/PanelContext';
import { shownPages } from '../read/pageView';
import { largestPage } from '../read/spreadShape';
import { useBookCrop } from '../read/useBookCrop';
import { useHoldKeys } from '../read/useHoldKeys';
import { AreaLayer } from '../show/AreaLayer';
import { rotateQuarter, type QuarterTurns } from '../show/captureImage';
import { NO_AREA, showReducer } from '../show/showState';
import { singlePageSpace, splitSpreadRect, spreadPictures, spreadSlotSpace, type SpreadPicture, type SpreadSpace } from '../show/spreadCapture';
import { usePagePictures } from '../show/usePagePictures';
import { useToolHosts } from '../tools/toolHosts';
import type { ToolProps } from '../tools/toolViews';
import { captureMap, captureMapPreview, mapName, resolveMapCapture } from './mapCapture';
import { MapConfirm } from './MapConfirm';

function defaultCollectionId(
  collections: readonly CollectionSummary[],
  preferred: string | null,
  bookCollection: string | null,
  atlasDefault: string | null,
): string {
  const has = (id: string | null): id is string => id !== null && collections.some((collection) => collection.id === id);
  if (has(preferred)) return preferred;
  if (has(bookCollection)) return bookCollection;
  if (has(atlasDefault)) return atlasDefault;
  return collections[0]?.id ?? '';
}

function notifyAdded(message: string, atlas: Atlas | null, created: CreatedMap, createScene: boolean): void {
  const manager = atlas?.assetManager;
  const open = createScene && created.sceneId
    ? manager?.openScenes && (() => manager.openScenes?.([created.sceneId!]))
    : manager?.openMaps && (() => manager.openMaps?.([created.id]));
  if (open && typeof activeDocument !== 'undefined') showUndoNotice(message, t('reader.map.showInLibrary'), open);
  else showNotice(message);
}

/**
 * Creating a library map (and optionally a scene) from a PDF page or two-page spread: reuses `AreaLayer`,
 * `showReducer`, `usePagePictures`, and `captureImage` / `spreadCapture` to support single-click embedded image
 * capture, free box drag, and seamless spine-spanning two-page stitching.
 */
export function MapTool({ viewer }: ToolProps): React.JSX.Element | null {
  const session = useBookSession();
  const book = useBookName();
  const atlas = useAtlas();
  const panel = usePanel();
  const pageCount = usePageCount();
  const hosts = useToolHosts();
  const crop = useBookCrop(session);
  const [state, dispatch] = useReducer(showReducer, NO_AREA);
  const [busy, setBusy] = useState<'map' | 'scene' | null>(null);
  const [customName, setCustomName] = useState<string | null>(null);
  const [preferredCollection, setPreferredCollection] = useState<string | null>(null);
  const [rotation, setRotation] = useState<QuarterTurns>(0);
  const [preview, setPreview] = useState<{ readonly key: string; readonly canvas: OffscreenCanvas | null; readonly loading: boolean }>({ key: '', canvas: null, loading: false });
  const saving = useRef(false);

  const view = viewOf(viewer.page, viewer.layout);
  const slots = viewSlots(view, pageCount, viewer.layout);
  const pages = shownPages(viewer, pageCount);
  const inView = `${viewer.layout}:${pages.join(',')}`;
  const inViewRef = useRef(inView);
  inViewRef.current = inView;
  // Portal into `.asi-book-spread__layer` whenever present so `MapConfirm` is never clipped by `.asi-reader-page__clip` on cropped single pages.
  const useSpreadLayer = hosts.spreadLayer !== null;
  const surfaceKey = useSpreadLayer && viewer.layout === 'spread' ? -((pages[0] ?? 0) + 1) : (pages[0] ?? 0);
  const targetHost = useSpreadLayer ? hosts.spreadLayer : (pages[0] !== undefined ? hosts.pages.get(pages[0]) ?? null : null);

  const slot0 = slots[0] ?? null;
  const slot1 = slots.length === 2 ? (slots[1] ?? null) : undefined;
  const space = useMemo((): SpreadSpace | null => {
    if (slot0 === null && (slot1 === undefined || slot1 === null)) return null;
    if (useSpreadLayer) {
      const activeSlots = slot1 === undefined ? [slot0] : [slot0, slot1];
      const slotSize = largestPage(session.document, pageCount, crop);
      return spreadSlotSpace(activeSlots, (page) => session.document.pageSize(page), slotSize, crop);
    }
    const page = slot0 ?? slot1;
    return page !== null && page !== undefined ? singlePageSpace(page, session.document.pageSize(page)) : null;
  }, [useSpreadLayer, slot0, slot1, session.document, pageCount, crop]);

  const picturesByPage = usePagePictures(session.document, pages);
  const pictures = useMemo(() => (space ? spreadPictures(space, picturesByPage) : []), [space, picturesByPage]);

  // Refresh available Atlas collections whenever a selection box opens.
  const boxOpen = state.kind === 'boxed' || state.kind === 'showing';
  const collections = useMemo((): readonly CollectionSummary[] => (
    atlas?.tokens ? collectionsOf(atlas.tokens) : []
  ), [atlas?.tokens, boxOpen]);
  const collectionId = defaultCollectionId(collections, preferredCollection, panel.collectionId(), atlas?.tokens?.defaultCollection() ?? null);

  // Clear selection on page turn or layout change.
  useEffect(() => dispatch({ type: 'turned' }), [inView, useSpreadLayer]);

  // Hold book keyboard shortcuts while the confirmation popover is open; Escape still cancels cleanly.
  const open = state.kind === 'drawing' || state.kind === 'boxed';
  useHoldKeys(panel.keys, boxOpen);
  useEffect(() => (open ? panel.keys.useEscape(() => {
    dispatch({ type: 'drop' });
    return true;
  }) : undefined), [panel.keys, open]);

  // Derive default name during render so `MapConfirm` receives it on initial mount before selecting the input text.
  const resolvedCapture = useMemo(() => (
    space && (state.kind === 'boxed' || state.kind === 'showing')
      ? resolveMapCapture(space, state.rect, state.source, (page) => session.document.pageSize(page))
      : null
  ), [space, state, session.document]);
  const selectionPages = resolvedCapture && resolvedCapture.pages.length > 0 ? resolvedCapture.pages : pages;
  const defaultTitle = boxOpen && selectionPages.length > 0 ? mapName(book, selectionPages) : '';
  const displayedName = customName ?? defaultTitle;
  useEffect(() => {
    if (!boxOpen) {
      setCustomName(null);
      setRotation(0);
    }
  }, [boxOpen]);

  const previewCanvasRef = useRef<OffscreenCanvas | null>(null);
  previewCanvasRef.current = preview.canvas;
  useEffect(() => () => {
    const canvas = previewCanvasRef.current;
    if (canvas) { canvas.width = 0; canvas.height = 0; }
  }, []);

  const previewKey = boxOpen && !(state.kind === 'boxed' && state.held) && resolvedCapture
    ? `${inView}|${resolvedCapture.slices.map((s) => `${s.page}:${s.rect.map((v) => Math.round(v * 10)).join(',')}:${s.draws?.join('.') ?? ''}`).join(';')}`
    : '';
  const resolvedCaptureRef = useRef(resolvedCapture);
  resolvedCaptureRef.current = resolvedCapture;
  useEffect(() => {
    const capture = resolvedCaptureRef.current;
    if (!previewKey || !capture) {
      setPreview((prev) => {
        if (prev.canvas) { prev.canvas.width = 0; prev.canvas.height = 0; }
        return prev.key === '' && prev.canvas === null && !prev.loading ? prev : { key: '', canvas: null, loading: false };
      });
      return undefined;
    }
    let cancelled = false;
    setPreview((prev) => (prev.key === previewKey ? prev : { key: previewKey, canvas: prev.canvas, loading: true }));
    void captureMapPreview(session.document, capture).then((canvas) => {
      if (cancelled) {
        if (canvas) { canvas.width = 0; canvas.height = 0; }
        return;
      }
      setPreview((prev) => {
        if (prev.canvas && prev.canvas !== canvas) { prev.canvas.width = 0; prev.canvas.height = 0; }
        return { key: previewKey, canvas, loading: false };
      });
    }, () => {
      if (!cancelled) setPreview((prev) => ({ key: prev.key, canvas: prev.canvas, loading: false }));
    });
    return () => { cancelled = true; };
  }, [previewKey, session.document]);

  const onRotate = useCallback((step: 1 | -1): void => setRotation((now) => rotateQuarter(now, step)), []);

  const acceptRect = useCallback((rect: Rect): boolean => (
    space !== null && splitSpreadRect(space, rect).length > 0
  ), [space]);

  const pickPicture = useCallback((picture: SpreadPicture): void => {
    if (state.kind !== 'none') return;
    dispatch({
      type: 'pick',
      page: surfaceKey,
      rect: picture.rect,
      source: { page: picture.page, rect: picture.sourceRect, draws: picture.draws },
    });
  }, [state.kind, surfaceKey]);

  const save = useCallback((createScene: boolean): void => {
    if (saving.current || !atlas?.libraryMaps || !space || state.kind !== 'boxed' || state.held) return;
    const trimmed = displayedName.trim();
    if (!trimmed || !collectionId) return;
    const resolved = resolveMapCapture(space, state.rect, state.source, (page) => session.document.pageSize(page));
    if (resolved.slices.length === 0) return;

    const startedView = inViewRef.current;
    saving.current = true;
    setBusy(createScene ? 'scene' : 'map');
    dispatch({ type: 'show' });
    Promise.all([captureMap(session.document, resolved, rotation), bookTag(atlas, session.pdf)])
      .then(([image, sourceTag]) => {
        const tag = sourceTag.trim();
        return atlas.libraryMaps!.create({
          collectionId,
          name: trimmed,
          image,
          ...(tag && { tags: [tag] }),
          ...(createScene && { createScene: true }),
        });
      })
      .then((created) => {
        dispatch({ type: 'shown' });
        const message = createScene && created.sceneId
          ? t('reader.map.addedWithScene', { name: trimmed })
          : t('reader.map.added', { name: trimmed });
        notifyAdded(message, atlas, created, createScene);
      }, (error: unknown) => {
        console.error('[Atlas Books] A map could not be added to Atlas', error);
        showNotice(t('reader.map.failed'));
        dispatch({ type: inViewRef.current === startedView ? 'failed' : 'shown' });
      })
      .finally(() => {
        saving.current = false;
        setBusy(null);
      });
  }, [atlas, space, state, displayedName, collectionId, session.document, session.pdf, rotation]);

  if (!space || !targetHost) return null;
  return createPortal(
    <AreaLayer
      surfaceKey={surfaceKey}
      size={space.size}
      state={state}
      dispatch={dispatch}
      pictures={pictures}
      onPickPicture={pickPicture}
      acceptRect={acceptRect}
      layerClassName="asi-show-layer asi-map-layer"
      areaClassName="asi-show-area asi-map-area"
    >
      <MapConfirm
        name={displayedName}
        onNameChange={setCustomName}
        collections={collections}
        collectionId={collectionId}
        onCollectionChange={setPreferredCollection}
        preview={preview.canvas}
        previewLoading={preview.loading}
        rotation={rotation}
        onRotate={onRotate}
        busy={state.kind === 'showing' ? busy : null}
        canSave={resolvedCapture !== null && resolvedCapture.slices.length > 0}
        onSave={save}
        onCancel={() => dispatch({ type: 'drop' })}
      />
    </AreaLayer>,
    targetHost,
    useSpreadLayer ? 'spread-map' : `page-map-${surfaceKey}`,
  );
}
