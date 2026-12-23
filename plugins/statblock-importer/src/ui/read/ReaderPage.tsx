import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Menu } from 'obsidian';
import { useStore } from 'zustand';
import { t } from '../../i18n';
import { croppedPageSize, cropVisible, isCropActive, NO_CROP } from '../../read/pageCrop';
import { pageSubpath } from '../../read/readerLinks';
import type { ReaderPage as ReaderPageData } from '../../read/readerTypes';
import { pointIn } from '../../read/spreads';
import { BitmapCanvas } from '../common/BitmapCanvas';
import type { PageSlot } from './SpreadView';
import { usePageRender } from './useScanRender';
import { cachedPageArtRects, usePageArtRects } from './usePageArtRects';
import { useBookSession, usePanel } from '../panel/PanelContext';
import { copyLink } from './bookLinks';
import { BookmarkRibbon } from './BookmarkRibbon';
import { selectedChars } from './domSelection';
import { copiedText } from '../../read/copiedText';
import { FindMarks, FlashMarks, HighlightMarks, PageLinks } from './PageMarks';
import { HighlightNoteBadges } from './HighlightNoteBadges';
import { PageDiceLinks } from './PageDiceLinks';
import { PageReferenceLinks } from './PageReferenceLinks';
import { highlightAt, selectionOf } from './pageText';
import { useHighlightPointer } from './useHighlightPointer';
import { LEAF_MS } from './leafTurn';
import { useReader } from './ReaderContext';
import { ReaderPopoverLayer } from './ReaderPopover';
import type { PagePopover } from './popoverMotion';
import { TextLayer } from './TextLayer';
import { stoppedTask } from '../../worker/protocol';
import { usePageHost } from '../tools/toolHosts';

/** What a press on the page lands on: the reader's own controls take it themselves. */
const CONTROLS = '.asi-reader-popover, .asi-reader-link, .asi-reader-note-badge';
const NO_HIGHLIGHTS: readonly never[] = [];
/** Wait this long after a rapid page step before asking the worker for the page's text layer. */
const FAST_READ_DELAY_MS = 220;
/** Wait until a turning leaf has landed before mounting or fetching the page's text layer. */
const LEAF_SETTLE_MS = LEAF_MS + 40;

function hasLeafTurning(element: HTMLElement | null): boolean {
  return element?.closest('.asi-book-spread__layer')?.querySelector('.asi-page-turn[data-turning]') != null;
}

function hasSelectionIn(element: HTMLElement | null): boolean {
  const selection = element?.ownerDocument.getSelection();
  if (!element || !selection || selection.isCollapsed || selection.rangeCount === 0) return false;
  return element.contains(selection.anchorNode) || element.contains(selection.focusNode);
}

/** The page's text and links, read from the worker once the page settles; `null` until then, or where it could not be read. */
function useReaderPage(page: number, box: React.RefObject<HTMLDivElement | null>, immediate: boolean, pagingFast: boolean): ReaderPageData | null {
  const job = useBookSession();
  const [data, setData] = useState<{ readonly job: object; readonly page: number; readonly data: ReaderPageData } | null>(null);
  const ready = data?.job === job && data.page === page;
  useEffect(() => {
    if (ready) return undefined;
    let live = true;
    let timer: number | null = null;
    const load = (): void => {
      job.reader.page(page).then((read) => {
        if (live) setData({ job, page, data: read });
      }, (error: unknown) => {
        if (!stoppedTask(error)) console.error(`[Atlas Books] Page ${page + 1} could not be read for the reader`, error);
      });
    };
    const delay = immediate ? 0 : hasLeafTurning(box.current) ? LEAF_SETTLE_MS : pagingFast ? FAST_READ_DELAY_MS : 0;
    if (delay > 0) timer = window.setTimeout(load, delay);
    else load();
    return () => {
      live = false;
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [job, page, box, immediate, pagingFast, ready]);
  return ready ? data.data : null;
}

/**
 * A page of the reader: its picture, its highlights and search matches, the place a link names lit, its text to
 * select (on this page alone while a selection is made) and its links. Releasing a selection opens its popover, a click
 * on a highlight opens the highlight's; a press beside the text pans a zoomed spread. Its menu copies the page's link.
 * Over all of it lies the element a tool that is on draws into (`toolHosts`), where the pointer is the tool's.
 */
export function ReaderPage({ page, side, width, height, scale, base, crop = NO_CROP, deferRenderMs = 0, slotFallback, onEmptyPress }: PageSlot): React.JSX.Element {
  const job = useBookSession();
  const { focus, dispatchFocus, mark, link, pagingFast = false } = useReader();
  const box = useRef<HTMLDivElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const toolHost = usePageHost(page);
  const [hovered, setHovered] = useState(false);
  const hoveredRef = useRef(false);
  hoveredRef.current = hovered;
  const [settledPage, setSettledPage] = useState<number | null>(null);
  const settledPageRef = useRef<number | null>(null);
  const settled = settledPage === page;
  const needsText = focus.kind === 'selecting' || (focus.kind === 'selection' && focus.selection.page === page);
  const immediateData = mark !== null || focus.kind !== 'idle' || (hovered && settled);
  const data = useReaderPage(page, box, immediateData, pagingFast);
  const rendered = usePageRender(page, scale, base, deferRenderMs, slotFallback);
  const bitmap = rendered?.bitmap ?? null;
  const bitmapPage = rendered?.page ?? page;
  const rawSize = job.document.pageSize(page);
  const size = useMemo(() => ({ width: rawSize.width, height: rawSize.height }), [rawSize.width, rawSize.height]);
  const cropped = isCropActive(crop);
  const visible = cropVisible(crop);
  const visibleSize = useMemo(() => croppedPageSize(size, crop), [size, crop]);
  const surfaceStyle = useMemo((): React.CSSProperties | undefined => {
    if (!cropped) return undefined;
    const innerW = width / visible.width;
    const innerH = height / visible.height;
    return { width: innerW, height: innerH, left: -crop.left * innerW, top: -crop.top * innerH };
  }, [cropped, width, height, visible.width, visible.height, crop.left, crop.top]);
  const tone = useStore(job.reader.store, (record) => record.tone ?? 'paper');
  const artRects = usePageArtRects(job.document, page, tone === 'dark', deferRenderMs);
  const bitmapSize = bitmapPage === page ? size : job.document.pageSize(bitmapPage);
  const bitmapArtRects = bitmapPage === page ? artRects : (tone === 'dark' ? cachedPageArtRects(job.document, bitmapPage) : artRects);
  const all = useStore(job.reader.store, (record) => record.highlights);
  const highlights = useMemo(() => (all.some((each) => each.page === page) ? all.filter((each) => each.page === page) : NO_HIGHLIGHTS), [all, page]);

  // Wait until any turning leaf over this page finishes before letting hover mount the text layer; check `:hover` once
  // settled so a pointer already parked on the page can select immediately without moving first, and skip re-rendering
  // when no pointer hovers the page.
  useEffect(() => {
    const element = box.current;
    const delay = hasLeafTurning(element) ? LEAF_SETTLE_MS : pagingFast ? FAST_READ_DELAY_MS : 0;
    const finish = (): void => {
      settledPageRef.current = page;
      if (hoveredRef.current || box.current?.matches(':hover')) {
        setSettledPage(page);
        if (!hoveredRef.current) setHovered(true);
      }
    };
    if (delay === 0) {
      finish();
      return undefined;
    }
    settledPageRef.current = null;
    const timer = window.setTimeout(finish, delay);
    return () => window.clearTimeout(timer);
  }, [page, pagingFast]);

  // A highlight shows it can be pressed: the pointer over it, and pressed.
  const pointing = useHighlightPointer(highlights, size, surface, page);
  const overHighlight = pointing.over !== null && highlights.some((each) => each.id === pointing.over) ? pointing.over : null;
  const pressedHighlight = pointing.pressed !== null && highlights.some((each) => each.id === pointing.pressed) ? pointing.pressed : null;

  const release = useCallback((clientX: number, clientY: number): void => {
    const element = box.current;
    const layer = element?.querySelector('.asi-reader-text');
    const chars = layer ? selectedChars(layer, element?.ownerDocument.getSelection() ?? null) : null;
    const selection = chars && data ? selectionOf(data, page, chars.from, chars.to) : null;
    if (selection) {
      dispatchFocus({ type: 'select', selection });
      return;
    }
    const bounds = highlights.length > 0 ? (surface.current ?? element)?.getBoundingClientRect() : null;
    const hit = bounds ? highlightAt(highlights, pointIn({ x: clientX, y: clientY }, bounds, size)) : null;
    dispatchFocus(hit ? { type: 'open', id: hit.id, page } : focus.kind === 'selecting' ? { type: 'select', selection: null } : { type: 'close' });
  }, [data, page, highlights, size, focus.kind, dispatchFocus]);

  // A press begun elsewhere, such as text selected in a note, may be let go over the page and is no press on it. React
  // hears a release before the document does, so the page still answers its own.
  const pressedHere = useRef(false);

  // A selection may end anywhere in the window, so its release is heard there.
  const selecting = focus.kind === 'selecting' && focus.page === page;
  useEffect(() => {
    const doc = box.current?.ownerDocument;
    if (!selecting || !doc) return undefined;
    const up = (event: PointerEvent): void => release(event.clientX, event.clientY);
    doc.addEventListener('pointerup', up);
    return () => doc.removeEventListener('pointerup', up);
  }, [selecting, release]);

  // The selection as text to paste: paragraphs, not the text layer's lines (`copiedText`).
  const selectedText = (): string => {
    const layer = box.current?.querySelector('.asi-reader-text');
    const chars = layer ? selectedChars(layer, box.current?.ownerDocument.getSelection() ?? null) : null;
    return chars && data ? copiedText(data, chars.from, chars.to) : '';
  };
  const { view } = usePanel();
  const menu = (event: React.MouseEvent): void => {
    event.preventDefault();
    const selected = selectedText();
    const shown = new Menu();
    if (selected.trim()) shown.addItem((item) => item.setTitle(t('reader.copyText')).setIcon('copy').onClick(() => void navigator.clipboard.writeText(selected)));
    shown.addItem((item) => item.setTitle(t('reader.copyPageLink')).setIcon('link').onClick(() => copyLink(link(pageSubpath(page), page))));
    // This page, at the height pressed, in another view of the book; none past the views a book may have.
    if (view) {
      const bounds = surface.current?.getBoundingClientRect() ?? event.currentTarget.getBoundingClientRect();
      const top = Math.max(0, pointIn({ x: event.clientX, y: event.clientY }, bounds, size).y);
      shown.addItem((item) => item.setTitle(t('reader.openView')).setIcon('copy-plus').setDisabled(!view.canOpenView()).onClick(() => void view.openView({ page, top })));
    }
    shown.showAtMouseEvent(event.nativeEvent);
  };

  const setOuterRef = useCallback((element: HTMLDivElement | null): void => {
    box.current = element;
    if (!cropped) surface.current = element;
  }, [cropped]);

  const open = focus.kind === 'highlight' && focus.page === page ? highlights.find((each) => each.id === focus.id) ?? null : null;
  const popover = useMemo((): PagePopover | null => {
    if (focus.kind === 'selection' && focus.selection.page === page) return { kind: 'selection', selection: focus.selection };
    if (open) return { kind: 'highlight', highlight: open };
    return null;
  }, [focus, page, open]);
  const showText = data !== null && (needsText || (settled && hovered));
  const enterPage = (): void => {
    if (!hoveredRef.current) {
      hoveredRef.current = true;
      setHovered(true);
    }
    if (settledPageRef.current === page && settledPage !== page) setSettledPage(page);
  };
  const content = (
    <>
      <BitmapCanvas bitmap={bitmap} className="asi-book-page__canvas asi-region__canvas" label={t('book.pageLabel', { page: page + 1 })} tone={tone} pageSize={bitmapSize} artRects={bitmapArtRects} />
      <HighlightMarks highlights={highlights} page={size} over={overHighlight} pressed={pressedHighlight} />
      {data && <FindMarks data={data} pageIndex={page} page={size} />}
      <FlashMarks pageIndex={page} page={size} />
      {showText && <TextLayer data={data} size={size} />}
      {data && <PageLinks data={data} page={size} />}
      {data && <PageReferenceLinks data={data} pageIndex={page} page={size} />}
      {data && <PageDiceLinks data={data} pageIndex={page} page={size} />}
      <HighlightNoteBadges highlights={highlights} pageIndex={page} page={size} />
      {toolHost && <div ref={toolHost} className="asi-reader-tool" />}
    </>
  );
  return (
    <div
      ref={setOuterRef}
      className="asi-book-page asi-reader-page"
      style={{ width, height }}
      data-reader-page={page}
      data-tone={tone !== 'paper' ? tone : undefined}
      data-cropped={cropped || undefined}
      data-selecting={selecting || undefined}
      data-locked={(focus.kind === 'selecting' && focus.page !== page) || undefined}
      data-over-highlight={overHighlight !== null || undefined}
      onPointerEnter={enterPage}
      onPointerMove={(event) => {
        enterPage();
        if (highlights.length > 0) pointing.move(event);
        else if (pointing.over !== null || pointing.pressed !== null) pointing.leave();
      }}
      onPointerLeave={(event) => {
        if (pointing.over !== null || pointing.pressed !== null) pointing.leave();
        // A tool's layer lies in the page in the document but elsewhere in React's tree: onto it, the pointer stays. The
        // target is read by shape, as the window or an element of a popout window is no `Node` of this window.
        const onto = event.relatedTarget;
        if (onto && 'nodeType' in onto && box.current?.contains(onto as Node)) return;
        if (!needsText && !hasSelectionIn(box.current)) {
          hoveredRef.current = false;
          setHovered(false);
        }
      }}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        const target = event.target as Element;
        if (target.closest(CONTROLS)) return;
        pressedHere.current = true;
        target.ownerDocument.addEventListener('pointerup', () => { pressedHere.current = false; }, { once: true });
        if (highlights.length > 0) pointing.down(event);
        if (!hoveredRef.current) {
          hoveredRef.current = true;
          setHovered(true);
        }
        if (settledPage !== page) {
          settledPageRef.current = page;
          setSettledPage(page);
        }
        if (target.closest('.asi-reader-text__span')) dispatchFocus({ type: 'press', page });
        else onEmptyPress(event);
      }}
      onPointerUp={(event) => {
        if (pointing.pressed !== null) pointing.up();
        if (event.button !== 0 || !pressedHere.current || selecting || (event.target as Element).closest(CONTROLS)) return;
        release(event.clientX, event.clientY);
      }}
      onContextMenu={menu}
      onCopy={(event) => {
        const selected = selectedText();
        if (!selected) return;
        event.preventDefault();
        event.clipboardData.setData('text/plain', selected);
      }}
    >
      {cropped ? (
        <div className="asi-reader-page__clip">
          <div ref={surface} className="asi-reader-page__surface" style={surfaceStyle}>
            {content}
          </div>
        </div>
      ) : content}
      <BookmarkRibbon page={page} size={visibleSize} side={side} />
      <ReaderPopoverLayer pageIndex={page} target={popover} data={data} page={size} crop={crop} />
    </div>
  );
}
