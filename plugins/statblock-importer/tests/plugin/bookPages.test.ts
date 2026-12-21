// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createStore } from 'zustand/vanilla';
import { bookProvider, type ProviderImporter } from '../../src/atlas/bookProvider';
import type { PdfDocument } from '../../src/book/pdfDocument';
import type { BookSession } from '../../src/book/BookSession';
import { BookPages } from '../../src/plugin/BookPages';
import { BookRests } from '../../src/plugin/bookRests';
import type { ReaderRecord } from '../../src/read/readerTypes';
import type { ImageDraw } from '../../src/source/pdfTypes';
import type { PageBitmap } from '../../src/worker/protocol';

const SHA = 'a'.repeat(64);

function makeBitmap(width = 200, height = 300): PageBitmap {
  const rgba = new Uint8ClampedArray(width * height * 4);
  rgba.fill(240);
  return { width, height, bitmap: null, rgba };
}

class FakeResizeObserver {
  static instances: FakeResizeObserver[] = [];
  constructor(private readonly callback: ResizeObserverCallback) {
    FakeResizeObserver.instances.push(this);
  }
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {
    FakeResizeObserver.instances = FakeResizeObserver.instances.filter((item) => item !== this);
  }
  static trigger(): void {
    for (const observer of FakeResizeObserver.instances) observer.callback([], observer as unknown as ResizeObserver);
  }
}

function makeSession(overrides: Partial<PdfDocument> = {}, tone: 'paper' | 'sepia' | 'dark' = 'paper'): BookSession {
  const doc: PdfDocument = {
    info: { sha256: SHA, pageCount: 20, pages: Array.from({ length: 20 }, () => ({ width: 600, height: 800 })), mayExtract: true } as unknown as PdfDocument['info'],
    pageSize: () => ({ width: 600, height: 800 }),
    pageImage: vi.fn(async () => makeBitmap()),
    cachedPageImage: vi.fn(() => null),
    regionImage: vi.fn(async () => makeBitmap()),
    picture: vi.fn(async () => new ArrayBuffer(0)),
    pagePicture: vi.fn(async () => new ArrayBuffer(0)),
    pageText: vi.fn(async () => []),
    readerPage: vi.fn(async () => ({ lines: [], links: [] }) as unknown as Awaited<ReturnType<PdfDocument['readerPage']>>),
    readPages: vi.fn(async () => undefined as never),
    rest: vi.fn(),
    close: vi.fn(),
    ...overrides,
  };
  const reader = { store: createStore<ReaderRecord>()(() => ({ tone } as ReaderRecord)) };
  return { sha256: SHA, document: doc, reader } as unknown as BookSession;
}

function makeHost(width = 300): { host: HTMLElement; setWidth: (next: number) => void } {
  let current = width;
  const host = document.createElement('div');
  Object.defineProperty(host, 'clientWidth', { configurable: true, get: () => current });
  host.getBoundingClientRect = () => ({ left: 0, top: 0, width: current, height: 400, right: current, bottom: 400, x: 0, y: 0, toJSON: () => ({}) });
  return { host, setWidth: (next) => { current = next; } };
}

describe('BookPages (BookProvider.showPage)', () => {
  const originalResizeObserver = globalThis.ResizeObserver;
  const originalImageData = globalThis.ImageData;
  const putImageData = vi.fn();

  beforeEach(() => {
    FakeResizeObserver.instances = [];
    vi.stubGlobal('ResizeObserver', FakeResizeObserver);
    vi.stubGlobal('ImageData', class {
      constructor(public data: Uint8ClampedArray, public width: number, public height: number) {}
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage: vi.fn(),
      putImageData,
    } as unknown as CanvasRenderingContext2D);
    putImageData.mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.stubGlobal('ResizeObserver', originalResizeObserver);
    vi.stubGlobal('ImageData', originalImageData);
  });

  it('paints a cached page synchronously and reports aspect and drawn without asking the worker', () => {
    const cached = makeBitmap(300, 400);
    const pageImage = vi.fn(async () => makeBitmap());
    const session = makeSession({ cachedPageImage: vi.fn(() => cached), pageImage });
    const rests = new BookRests(vi.fn(), 1000);
    const pages = new BookPages({ sessions: { forBook: () => session }, openBook: vi.fn(async () => session) }, rests);

    const { host } = makeHost(300);
    const shown = { sized: vi.fn(), drawn: vi.fn(), failed: vi.fn() };
    const remove = pages.show(SHA, 'page=5', host, shown);

    expect(shown.sized).toHaveBeenCalledWith(0.75);
    expect(shown.drawn).toHaveBeenCalledTimes(1);
    expect(shown.failed).not.toHaveBeenCalled();
    expect(pageImage).not.toHaveBeenCalled();
    expect(rests.shows(SHA)).toBe(true);
    expect(host.querySelector('canvas')).not.toBeNull();

    remove();
    expect(rests.shows(SHA)).toBe(false);
    expect(host.childElementCount).toBe(0);
  });

  it('renders an uncached page via pageImage, debounces sharp re-renders on resize, and aborts on remove', async () => {
    vi.useFakeTimers();
    let lastSignal: AbortSignal | undefined;
    const pageImage = vi.fn((_page: number, _rect: unknown, _scale: number, signal: AbortSignal) => {
      lastSignal = signal;
      return Promise.resolve(makeBitmap());
    });
    const session = makeSession({ pageImage });
    const rests = new BookRests(vi.fn(), 1000);
    const pages = new BookPages({ sessions: { forBook: () => session }, openBook: vi.fn(async () => session) }, rests);

    const { host, setWidth } = makeHost(300);
    const shown = { sized: vi.fn(), drawn: vi.fn(), failed: vi.fn() };
    const remove = pages.show(SHA, 'page=3', host, shown);

    await vi.waitFor(() => expect(shown.drawn).toHaveBeenCalledTimes(1));
    expect(pageImage).toHaveBeenCalledTimes(1);
    expect(pageImage.mock.calls[0]?.[0]).toBe(2);

    // Resize host during wheel zoom: does not re-render immediately, waits until size settles.
    setWidth(500);
    FakeResizeObserver.trigger();
    setWidth(560);
    FakeResizeObserver.trigger();
    expect(pageImage).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(150);
    expect(pageImage).toHaveBeenCalledTimes(2);

    // Removing during an in-flight render aborts its signal.
    pageImage.mockImplementationOnce((_p, _r, _s, signal) => {
      lastSignal = signal;
      return new Promise(() => undefined);
    });
    setWidth(720);
    FakeResizeObserver.trigger();
    await vi.advanceTimersByTimeAsync(150);
    expect(lastSignal).toBeDefined();
    expect(lastSignal!.aborted).toBe(false);
    remove();
    expect(lastSignal!.aborted).toBe(true);
  });

  it('calls failed and releases BookRests hold for invalid subpath, out-of-range page, zero dimensions, or failed/missing book', async () => {
    const session = makeSession();
    const zeroDoc = makeSession({ pageSize: () => ({ width: 0, height: 0 }) });
    const rests = new BookRests(vi.fn(), 1000);
    const MISSING = 'b'.repeat(64);
    const REJECT = 'c'.repeat(64);
    const ZERO = 'd'.repeat(64);
    const pages = new BookPages({
      sessions: { forBook: (id) => (id === ZERO ? zeroDoc : null) },
      openBook: vi.fn(async (id) => {
        if (id === SHA) return session;
        if (id === REJECT) throw new Error('open failed');
        return null;
      }),
    }, rests);

    const badSubpath = { sized: vi.fn(), drawn: vi.fn(), failed: vi.fn() };
    pages.show(SHA, 'not-a-page', makeHost(300).host, badSubpath);
    expect(badSubpath.failed).toHaveBeenCalledTimes(1);
    expect(rests.shows(SHA)).toBe(false);

    const outOfRange = { sized: vi.fn(), drawn: vi.fn(), failed: vi.fn() };
    pages.show(SHA, 'page=99', makeHost(300).host, outOfRange);
    await vi.waitFor(() => expect(outOfRange.failed).toHaveBeenCalledTimes(1));
    expect(rests.shows(SHA)).toBe(false);

    const zeroSized = { sized: vi.fn(), drawn: vi.fn(), failed: vi.fn() };
    pages.show(ZERO, 'page=1', makeHost(300).host, zeroSized);
    expect(zeroSized.failed).toHaveBeenCalledTimes(1);
    expect(rests.shows(ZERO)).toBe(false);

    const missingBook = { sized: vi.fn(), drawn: vi.fn(), failed: vi.fn() };
    pages.show(MISSING, 'page=1', makeHost(300).host, missingBook);
    await vi.waitFor(() => expect(missingBook.failed).toHaveBeenCalledTimes(1));
    expect(rests.shows(MISSING)).toBe(false);

    const rejectedBook = { sized: vi.fn(), drawn: vi.fn(), failed: vi.fn() };
    pages.show(REJECT, 'page=1', makeHost(300).host, rejectedBook);
    await vi.waitFor(() => expect(rejectedBook.failed).toHaveBeenCalledTimes(1));
    expect(rests.shows(REJECT)).toBe(false);
  });

  it('repaints dark-mode preview once warmPageArtRects resolves for an uncached page', async () => {
    let resolveDraws: (draws: readonly ImageDraw[]) => void = () => undefined;
    const imageDraws = vi.fn(() => new Promise<readonly ImageDraw[]>((resolve) => {
      resolveDraws = resolve;
    }));
    const cached = makeBitmap(300, 400);
    const session = makeSession({ cachedPageImage: vi.fn(() => cached), imageDraws }, 'dark');
    const rests = new BookRests(vi.fn(), 1000);
    const pages = new BookPages({ sessions: { forBook: () => session }, openBook: vi.fn(async () => session) }, rests);

    const { host } = makeHost(300);
    const shown = { sized: vi.fn(), drawn: vi.fn(), failed: vi.fn() };
    const remove = pages.show(SHA, 'page=2', host, shown);

    expect(shown.drawn).toHaveBeenCalledTimes(1);
    expect(imageDraws).toHaveBeenCalledWith(1);
    const paintsBefore = putImageData.mock.calls.length;

    resolveDraws([{ bbox: [50, 50, 250, 250], visible: [50, 50, 250, 250], kind: 'image' }]);
    await vi.waitFor(() => expect(putImageData.mock.calls.length).toBeGreaterThan(paintsBefore));
    remove();
  });

  it('forwards showPage through bookProvider only when pages is passed', () => {
    const parts = {
      library: { getSnapshot: () => ({ books: [] }), subscribe: () => () => undefined },
      sessions: { extracts: true },
      adds: { getSnapshot: () => [], subscribe: () => () => undefined },
      bookOverlay: { canOpenView: () => false, openView: () => true },
    } as unknown as ProviderImporter;

    expect(bookProvider(parts).showPage).toBeUndefined();
    const remove = vi.fn();
    const show = vi.fn(() => remove);
    const host = document.createElement('div');
    const shown = { sized: vi.fn(), drawn: vi.fn(), failed: vi.fn() };
    const returned = bookProvider(parts, null, null, { show }).showPage?.(SHA, 'page=4', host, shown);
    expect(show).toHaveBeenCalledWith(SHA, 'page=4', host, shown);
    expect(returned).toBe(remove);
  });
});
