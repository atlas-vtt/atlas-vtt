import type { AtlasPageShown } from '../atlas/atlasBooks';
import type { BookSession } from '../book/BookSession';
import type { BookSessions } from '../book/BookSessions';
import { parseBookSubpath } from '../read/readerLinks';
import type { PageTone } from '../read/readerTypes';
import { drawBitmap, isBitmapDrawable } from '../ui/common/BitmapCanvas';
import { drawTonedBitmap } from '../ui/common/drawTonedBitmap';
import { cachedPageArtRects, hasCachedPageArtRects, warmPageArtRects } from '../ui/read/usePageArtRects';
import { renderScale } from '../ui/read/useScanRender';
import type { PageBitmap } from '../worker/protocol';
import type { BookRests } from './bookRests';
import type { Importer } from './Importer';

/** Highest pixel-per-point render scale for a floating page preview, bounding memory on HiDPI displays. */
const MAX_PREVIEW_SCALE = 4;
/** Quiet time after a host resize before asking the PDF worker for a sharp re-render. */
const RESIZE_SETTLE_MS = 120;

const HOST_CLASSES = ['asi-importer', 'asi-page-preview-host'] as const;
const CANVAS_CLASS = 'asi-page-preview-canvas';

const toneOf = (session: BookSession): PageTone => session.reader.store.getState().tone ?? 'paper';

export type PagePreviewImporter = {
  readonly sessions: Pick<BookSessions, 'forBook'>;
  readonly openBook: Importer['openBook'];
};

function hostWidth(host: HTMLElement): number {
  return host.clientWidth || host.getBoundingClientRect().width;
}

function paintPage(canvas: HTMLCanvasElement, session: BookSession, page: number, bitmap: PageBitmap, tone: PageTone): boolean {
  if (!isBitmapDrawable(bitmap)) return false;
  if (tone === 'paper') return drawBitmap(canvas, bitmap);
  const pageSize = session.document.pageSize(page);
  const artRects = tone === 'dark' ? cachedPageArtRects(session.document, page) : [];
  return drawTonedBitmap(canvas, bitmap, tone, pageSize, artRects) || drawBitmap(canvas, bitmap);
}

/**
 * Single-page previews rendered inside boxes of Atlas's (`BookProvider.showPage`): draws only the page's bitmap
 * through the book's existing worker and cache, stretches cleanly during host resizes (wheel zoom), and re-renders
 * sharply once the size settles. Nothing runs once removed or while no preview is shown.
 */
export class BookPages {
  private readonly shown = new Map<HTMLElement, () => void>();

  constructor(private readonly importer: PagePreviewImporter, private readonly rests: Pick<BookRests, 'hold'>) {}

  show(sha256: string, subpath: string, host: HTMLElement, shown: AtlasPageShown): () => void {
    this.shown.get(host)?.();
    const place = parseBookSubpath(subpath);
    if (!place) {
      shown.failed();
      return () => undefined;
    }

    const release = this.rests.hold(sha256);
    host.classList.add(...HOST_CLASSES);
    let removed = false;
    let observer: ResizeObserver | null = null;
    let settleTimer: number | null = null;
    let inflight: AbortController | null = null;
    let stopRenders: (() => void) | null = null;
    let stopTone: (() => void) | null = null;

    const cancelWork = (): void => {
      if (settleTimer !== null) {
        window.clearTimeout(settleTimer);
        settleTimer = null;
      }
      inflight?.abort();
      inflight = null;
    };

    const remove = (): void => {
      if (removed) return;
      removed = true;
      cancelWork();
      observer?.disconnect();
      observer = null;
      stopRenders?.();
      stopRenders = null;
      stopTone?.();
      stopTone = null;
      host.replaceChildren();
      host.classList.remove(...HOST_CLASSES);
      release();
      if (this.shown.get(host) === remove) this.shown.delete(host);
    };
    this.shown.set(host, remove);

    const fail = (): void => {
      release();
      shown.failed();
    };

    const attach = (session: BookSession): void => {
      if (removed) return;
      const { document: doc } = session;
      if (place.page < 0 || place.page >= doc.info.pageCount) {
        fail();
        return;
      }
      const size = doc.pageSize(place.page);
      if (size.width <= 0 || size.height <= 0) {
        fail();
        return;
      }

      shown.sized(size.width / size.height);
      if (removed) return;

      const canvas = host.ownerDocument.createElement('canvas');
      canvas.className = CANVAS_CLASS;
      host.replaceChildren(canvas);

      let painted = false;
      let paintedScale = 0;
      let paintedTone: PageTone = toneOf(session);
      let paintedRevision = doc.renderRevision?.() ?? 0;
      let paintedArt = false;
      let paintedBitmap: PageBitmap | null = null;

      const warmDarkArt = (revision: number): void => {
        if (!doc.imageDraws || hasCachedPageArtRects(doc, place.page)) return;
        warmPageArtRects(doc, [place.page], () => {
          if (removed || toneOf(session) !== 'dark' || (doc.renderRevision?.() ?? 0) !== revision) return;
          if (cachedPageArtRects(doc, place.page).length === 0) {
            paintedArt = true;
            return;
          }
          const reusable = (paintedBitmap && isBitmapDrawable(paintedBitmap) ? paintedBitmap : null)
            ?? doc.cachedPageImage(place.page, null, paintedScale);
          if (reusable && paintPage(canvas, session, place.page, reusable, 'dark')) {
            paintedBitmap = reusable;
            paintedArt = true;
          } else {
            paintedArt = false;
            renderForWidth(hostWidth(host), true);
          }
        });
      };

      const finishPaint = (bitmap: PageBitmap, scale: number, tone: PageTone, revision: number): boolean => {
        if (!paintPage(canvas, session, place.page, bitmap, tone)) return false;
        painted = true;
        paintedScale = scale;
        paintedTone = tone;
        paintedRevision = revision;
        paintedBitmap = bitmap;
        paintedArt = tone !== 'dark' || !doc.imageDraws || hasCachedPageArtRects(doc, place.page);
        if (tone === 'dark' && !paintedArt) warmDarkArt(revision);
        shown.drawn();
        return true;
      };

      const requestRender = (scale: number, tone: PageTone, revision: number): void => {
        cancelWork();
        const controller = new AbortController();
        inflight = controller;
        doc.pageImage(place.page, null, scale, controller.signal).then(
          (bitmap) => {
            if (removed || controller.signal.aborted) return;
            inflight = null;
            if (!finishPaint(bitmap, scale, tone, revision) && !painted) shown.failed();
          },
          () => {
            if (removed || controller.signal.aborted) return;
            inflight = null;
            if (!painted) shown.failed();
          },
        );
      };

      const renderForWidth = (width: number, immediate: boolean): void => {
        if (removed || width <= 0) return;
        const dpr = host.ownerDocument.defaultView?.devicePixelRatio || 1;
        const raw = renderScale(width, size.width, dpr);
        const scale = raw > 0 ? Math.min(MAX_PREVIEW_SCALE, raw) : 0;
        if (scale <= 0) return;

        const tone = toneOf(session);
        const revision = doc.renderRevision?.() ?? 0;
        if (painted && paintedArt && scale === paintedScale && tone === paintedTone && revision === paintedRevision) {
          cancelWork();
          return;
        }

        const cached = doc.cachedPageImage(place.page, null, scale);
        if (cached && isBitmapDrawable(cached)) {
          cancelWork();
          if (finishPaint(cached, scale, tone, revision)) return;
        }

        if (immediate || !painted) {
          requestRender(scale, tone, revision);
        } else {
          // Keep the previous bitmap stretched smoothly at 60 fps while the host resizes; render sharp once settled.
          cancelWork();
          settleTimer = window.setTimeout(() => {
            settleTimer = null;
            requestRender(scale, toneOf(session), doc.renderRevision?.() ?? 0);
          }, RESIZE_SETTLE_MS);
        }
      };

      stopRenders = doc.subscribeRenders?.(() => renderForWidth(hostWidth(host), true)) ?? null;
      let lastTone: PageTone = toneOf(session);
      stopTone = session.reader.store.subscribe(() => {
        const nextTone = toneOf(session);
        if (nextTone === lastTone) return;
        lastTone = nextTone;
        renderForWidth(hostWidth(host), true);
      });

      if (typeof ResizeObserver !== 'undefined') {
        observer = new ResizeObserver(() => renderForWidth(hostWidth(host), !painted));
        observer.observe(host);
      }

      renderForWidth(hostWidth(host), true);
    };

    const live = this.importer.sessions.forBook(sha256);
    if (live) {
      attach(live);
    } else {
      void this.importer.openBook(sha256).then(
        (session) => {
          if (removed) return;
          if (!session) fail();
          else attach(session);
        },
        () => {
          if (!removed) fail();
        },
      );
    }

    return remove;
  }

  /** The importer goes: every page preview shown in Atlas's boxes goes with it. */
  closeAll(): void {
    for (const remove of [...this.shown.values()]) remove();
  }
}
