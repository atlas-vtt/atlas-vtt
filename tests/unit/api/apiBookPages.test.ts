// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAtlasApi } from '../../../src/app/api/atlasApi';
import type { BookProvider, PageShown, StashPageRequest } from '../../../src/app/api/apiTypes';
import { bookProvider } from '../../../src/app/books/bookProvider';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

function provider(fields: Record<string, unknown> = {}): BookProvider {
  return {
    id: 'reader',
    open: vi.fn(), add: vi.fn(), drop: vi.fn(),
    status: vi.fn(() => null),
    subscribe: vi.fn(() => () => undefined),
    forget: vi.fn(async () => undefined),
    collectionChanged: vi.fn(),
    ...fields,
  } as never;
}

function register(fields: Record<string, unknown> = {}): BookProvider {
  const { app } = createInMemoryApp();
  const api = createAtlasApi(app, () => app, '1.0.0', { openAssetManager: vi.fn(), openStartPage: () => Promise.resolve(null) });
  api.books.setProvider(provider(fields));
  const registered = bookProvider.get();
  if (!registered) throw new Error('no provider registered');
  return registered;
}

function told(): PageShown & { [K in keyof PageShown]: ReturnType<typeof vi.fn> } {
  return { sized: vi.fn(), drawn: vi.fn(), failed: vi.fn() };
}

afterEach(() => {
  bookProvider.clear();
  vi.restoreAllMocks();
});

describe('a book page shown by the provider', () => {
  it('is offered only by a provider that shows pages, and opening at a place only by one that opens there', () => {
    const plain = register();
    expect(plain.showPage).toBeUndefined();
    expect(plain.openAt).toBeUndefined();
    const openAt = vi.fn();
    const removed = vi.fn();
    const showPage = vi.fn(() => removed);
    const able = register({ openAt, showPage });
    able.openAt?.('a1', 'page=12');
    expect(openAt).toHaveBeenCalledWith('a1', 'page=12');
    const host = document.createElement('div');
    const remove = able.showPage?.('a1', 'page=12', host, told());
    expect(showPage).toHaveBeenCalledWith('a1', 'page=12', host, expect.objectContaining({ sized: expect.any(Function) }));
    remove?.();
    expect(removed).toHaveBeenCalledTimes(1);
  });

  it('passes on the page\'s shape and that it is drawn, only once, and nothing after it failed', () => {
    let page: PageShown | null = null;
    const able = register({ showPage: (_book: string, _subpath: string, _host: HTMLElement, shown: PageShown) => { page = shown; return () => undefined; } });
    const shown = told();
    able.showPage?.('a1', 'page=2', document.createElement('div'), shown);
    const provided = page as PageShown | null;
    provided?.sized(0.7);
    provided?.sized(-1);
    provided?.sized(Number.NaN);
    provided?.drawn();
    provided?.drawn();
    provided?.failed();
    provided?.failed();
    provided?.sized(0.5);
    expect(shown.sized.mock.calls).toEqual([[0.7]]);
    expect(shown.drawn).toHaveBeenCalledTimes(1);
    expect(shown.failed).toHaveBeenCalledTimes(1);
  });

  it('says the page cannot be shown where the provider throws, and keeps the failures of its remover its own', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const shown = told();
    const throwing = register({ showPage: () => { throw new Error('provider bug'); } });
    expect(() => throwing.showPage?.('a1', 'page=2', document.createElement('div'), shown)()).not.toThrow();
    expect(shown.failed).toHaveBeenCalledTimes(1);
    const badRemover = register({ showPage: () => () => { throw new Error('provider bug'); } });
    expect(() => badRemover.showPage?.('a1', 'page=2', document.createElement('div'), told())()).not.toThrow();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const throwingOpen = register({ openAt: () => { throw new Error('provider bug'); } });
    expect(() => throwingOpen.openAt?.('a1', 'page=2')).not.toThrow();
  });

  it('forwards stashPage with one-shot removal, guards throws, and omits it when absent', () => {
    const plain = register();
    expect(plain.stashPage).toBeUndefined();

    const removed = vi.fn();
    let captured: StashPageRequest | null = null;
    const stashPage = vi.fn((req: StashPageRequest) => {
      captured = req;
      return removed;
    });
    const able = register({ stashPage });
    const onShow = vi.fn();
    const onClose = vi.fn();
    const remove = able.stashPage?.({ bookId: 'a1', label: 'Page 4', thumbnail: 'data:image/jpeg;base64,abc', onShow, onClose });
    expect(stashPage).toHaveBeenCalledWith(expect.objectContaining({ bookId: 'a1', label: 'Page 4', thumbnail: 'data:image/jpeg;base64,abc' }));

    // Callbacks fire at most once across onShow / onClose.
    captured!.onShow();
    captured!.onShow();
    captured!.onClose();
    expect(onShow).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();

    // Remover is one-shot.
    remove?.();
    remove?.();
    expect(removed).toHaveBeenCalledTimes(1);

    // Calling remove prevents any subsequent late callback from firing.
    const lateShow = vi.fn();
    const lateClose = vi.fn();
    const remove2 = able.stashPage?.({ bookId: 'a1', label: 'Page 5', onShow: lateShow, onClose: lateClose });
    remove2?.();
    captured!.onShow();
    captured!.onClose();
    expect(lateShow).not.toHaveBeenCalled();
    expect(lateClose).not.toHaveBeenCalled();

    // Provider throws, returns non-function, or bad remover stay isolated; throw/non-function calls onShow synchronously.
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const onShowThrow = vi.fn();
    const throwing = register({ stashPage: () => { throw new Error('provider bug'); } });
    expect(() => throwing.stashPage?.({ bookId: 'a1', label: 'P', onShow: onShowThrow, onClose: vi.fn() })()).not.toThrow();
    expect(onShowThrow).toHaveBeenCalledTimes(1);
    const onShowInvalid = vi.fn();
    const invalidReturn = register({ stashPage: () => null });
    expect(() => invalidReturn.stashPage?.({ bookId: 'a1', label: 'P', onShow: onShowInvalid, onClose: vi.fn() })()).not.toThrow();
    expect(onShowInvalid).toHaveBeenCalledTimes(1);
    const badRemover = register({ stashPage: () => () => { throw new Error('provider bug'); } });
    expect(() => badRemover.stashPage?.({ bookId: 'a1', label: 'P', onShow: vi.fn(), onClose: vi.fn() })()).not.toThrow();
  });

  it('makes showPage remover one-shot and mutes late callbacks after removal', () => {
    let page: PageShown | null = null;
    const removed = vi.fn();
    const able = register({
      showPage: (_book: string, _subpath: string, _host: HTMLElement, shown: PageShown) => {
        page = shown;
        return removed;
      },
    });
    const shown = told();
    const remove = able.showPage?.('a1', 'page=2', document.createElement('div'), shown);
    remove?.();
    remove?.();
    expect(removed).toHaveBeenCalledTimes(1);

    const late = page as PageShown | null;
    late?.sized(0.75);
    late?.drawn();
    late?.failed();
    expect(shown.sized).not.toHaveBeenCalled();
    expect(shown.drawn).not.toHaveBeenCalled();
    expect(shown.failed).not.toHaveBeenCalled();
  });
});
