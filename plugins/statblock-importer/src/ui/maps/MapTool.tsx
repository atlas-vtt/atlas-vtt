import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Atlas } from '../../atlas/atlas';
import { collectionsOf, type CollectionSummary } from '../../atlas/atlasLibrary';
import type { CreatedMap } from '../../atlas/atlasMaps';
import { t } from '../../i18n';
import { showNotice, showUndoNotice } from '../notice/notices';
import { useAtlas, useBookName, useBookSession, usePageCount, usePanel } from '../panel/PanelContext';
import { shownPages } from '../read/pageView';
import { largestPage } from '../read/spreadShape';
import { useBookCrop } from '../read/useBookCrop';
import { useHoldKeys } from '../read/useHoldKeys';
import { AreaLayer } from '../show/AreaLayer';
import { NO_AREA, showReducer } from '../show/showState';
import { singlePageSpace, spreadPictures, twoPageSpace, type SpreadPicture, type SpreadSpace } from '../show/spreadCapture';
import { usePagePictures } from '../show/usePagePictures';
import { useToolHosts } from '../tools/toolHosts';
import type { ToolProps } from '../tools/toolViews';
import { captureMap, mapName, resolveMapCapture } from './mapCapture';
import { MapConfirm } from './MapConfirm';

/** Virtual surface key for a two-page spread overlay (negative so it never collides with 0-based page numbers). */
const SPREAD_SURFACE = -1;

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
  const [name, setName] = useState('');
  const [nameEdited, setNameEdited] = useState(false);
  const [preferredCollection, setPreferredCollection] = useState<string | null>(null);
  const saving = useRef(false);

  const pages = shownPages(viewer, pageCount);
  const inView = pages.join(',');
  const isSpread = pages.length === 2 && hosts.spreadLayer !== null;
  const surfaceKey = isSpread ? SPREAD_SURFACE : (pages[0] ?? 0);
  const targetHost = isSpread ? hosts.spreadLayer : (pages[0] !== undefined ? hosts.pages.get(pages[0]) ?? null : null);

  const space = useMemo((): SpreadSpace | null => {
    if (pages.length === 0) return null;
    if (isSpread) {
      const slotSize = largestPage(session.document, pageCount, crop);
      return twoPageSpace(pages[0]!, pages[1]!, (page) => session.document.pageSize(page), slotSize, crop);
    }
    return singlePageSpace(pages[0]!, session.document.pageSize(pages[0]!));
  }, [isSpread, pages[0], pages[1], session.document, pageCount, crop]);

  const picturesByPage = usePagePictures(session.document, pages);
  const pictures = useMemo(() => (space ? spreadPictures(space, picturesByPage) : []), [space, picturesByPage]);

  // Refresh available Atlas collections whenever a selection box opens.
  const boxOpen = state.kind === 'boxed' || state.kind === 'showing';
  const collections = useMemo((): readonly CollectionSummary[] => (
    atlas?.tokens ? collectionsOf(atlas.tokens) : []
  ), [atlas?.tokens, boxOpen]);
  const collectionId = defaultCollectionId(collections, preferredCollection, panel.collectionId(), atlas?.tokens?.defaultCollection() ?? null);

  // Clear selection on page turn or layout change.
  useEffect(() => dispatch({ type: 'turned' }), [inView, isSpread]);

  // Hold book keyboard shortcuts while the confirmation popover is open; Escape still cancels cleanly.
  const open = state.kind === 'drawing' || state.kind === 'boxed';
  useHoldKeys(panel.keys, boxOpen);
  useEffect(() => (open ? panel.keys.useEscape(() => {
    dispatch({ type: 'drop' });
    return true;
  }) : undefined), [panel.keys, open]);

  // Reset edited flag when no box is open; keep default name synced to the spanned page(s) while unedited.
  const selectionPages = useMemo((): readonly number[] => {
    if (!space || (state.kind !== 'boxed' && state.kind !== 'showing')) return [];
    const resolved = resolveMapCapture(space, state.rect, state.source, (page) => session.document.pageSize(page));
    return resolved.pages.length > 0 ? resolved.pages : pages;
  }, [space, state, session.document, pages]);
  const defaultTitle = selectionPages.length > 0 ? mapName(book, selectionPages) : '';
  useEffect(() => {
    if (!boxOpen) {
      setNameEdited(false);
      setName('');
    } else if (!nameEdited) {
      setName(defaultTitle);
    }
  }, [boxOpen, nameEdited, defaultTitle]);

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
    const trimmed = name.trim();
    if (!trimmed || !collectionId) return;
    const resolved = resolveMapCapture(space, state.rect, state.source, (page) => session.document.pageSize(page));
    if (resolved.slices.length === 0) return;

    saving.current = true;
    setBusy(createScene ? 'scene' : 'map');
    dispatch({ type: 'show' });
    captureMap(session.document, resolved)
      .then((image) => atlas.libraryMaps!.create({ collectionId, name: trimmed, image, ...(createScene && { createScene: true }) }))
      .then((created) => {
        dispatch({ type: 'shown' });
        const message = createScene && created.sceneId
          ? t('reader.map.addedWithScene', { name: trimmed })
          : t('reader.map.added', { name: trimmed });
        notifyAdded(message, atlas, created, createScene);
      }, (error: unknown) => {
        console.error('[Atlas Books] A map could not be added to Atlas', error);
        showNotice(t('reader.map.failed'));
        dispatch({ type: 'failed' });
      })
      .finally(() => {
        saving.current = false;
        setBusy(null);
      });
  }, [atlas, space, state, name, collectionId, session.document]);

  if (!space || !targetHost) return null;
  return createPortal(
    <AreaLayer
      surfaceKey={surfaceKey}
      size={space.size}
      state={state}
      dispatch={dispatch}
      pictures={pictures}
      onPickPicture={pickPicture}
      layerClassName="asi-show-layer asi-map-layer"
      areaClassName="asi-show-area asi-map-area"
    >
      <MapConfirm
        name={name}
        onNameChange={(value) => {
          setName(value);
          setNameEdited(true);
        }}
        collections={collections}
        collectionId={collectionId}
        onCollectionChange={setPreferredCollection}
        busy={busy}
        onSave={save}
        onCancel={() => dispatch({ type: 'drop' })}
      />
    </AreaLayer>,
    targetHost,
    isSpread ? 'spread-map' : `page-map-${surfaceKey}`,
  );
}
