// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAtlasApi } from '../../../src/app/api/atlasApi';
import type { BookProvider, PageShown } from '../../../src/app/api/apiTypes';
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
});
