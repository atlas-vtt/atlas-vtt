// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MotionGlobalConfig } from 'framer-motion';
import type { App } from 'obsidian';
import AssetManager from '../../../src/app/packages/components/asset-manager/AssetManager';
import type { Tab } from '../../../src/app/packages/components/asset-manager/types';
import type { BookProvider } from '../../../src/app/api/apiTypes';
import { bookProvider } from '../../../src/app/books/bookProvider';
import { takeBook } from '../../../src/app/books/libraryBooks';
import { AssetService } from '../../../src/app/services/AssetService';
import { AtlasUIContext } from '../../../src/app/react/root/AtlasUIContext';
import { t } from '../../../src/app/i18n';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

vi.mock('../../../src/app/react/ViewStoreContext', () => ({
  useOptionalAtlasStore: (_selector: unknown, fallback: unknown) => fallback,
}));

interface Searching {
  readonly provider: BookProvider;
  /** Every call of the provider's search: its query, collection and box. */
  readonly calls: { query: string; collectionId: string; host: HTMLElement }[];
  readonly removed: ReturnType<typeof vi.fn>;
}

function reader(searches: boolean): Searching {
  const calls: Searching['calls'] = [];
  const removed = vi.fn();
  const provider = {
    id: 'reader', open: vi.fn(), add: vi.fn(), drop: vi.fn(), status: () => null,
    subscribe: () => () => undefined, forget: vi.fn(async () => undefined), collectionChanged: vi.fn(),
    ...(searches && {
      search: (query: string, collectionId: string, host: HTMLElement) => {
        calls.push({ query, collectionId, host });
        host.textContent = `In the text: ${query}`;
        return removed;
      },
    }),
  } as BookProvider;
  return { provider, calls, removed };
}

async function library(searches: boolean): Promise<Searching & { app: App; collection: string }> {
  AssetService.resetInstance();
  const { app } = createInMemoryApp();
  const assets = AssetService.getInstance(app);
  await assets.initialize();
  const collection = assets.getDefaultCollectionId();
  const searching = reader(searches);
  bookProvider.set(searching.provider);
  await takeBook(app, searching.provider, { id: 'a1', name: 'Field Guide', collectionId: collection, coverPath: null, pdfPath: null, workedAt: null }, () => true);
  await takeBook(app, searching.provider, { id: 'b2', name: 'Atlas of Ruins', collectionId: collection, coverPath: null, pdfPath: null, workedAt: null }, () => true);
  return { ...searching, app, collection };
}

function open(app: App, tab: Tab): void {
  render(
    <AtlasUIContext.Provider value={{ app, view: null, pixiApp: null, renderer: null }}>
      <AssetManager isOpen onClose={() => undefined} initialTab={tab} />
    </AtlasUIContext.Provider>,
  );
}

const type = (text: string): void => { fireEvent.change(screen.getByRole('combobox'), { target: { value: text } }); };
/** How many books the Books section lists: the grid's cards are not laid out without a browser. */
const listed = (): string | null | undefined => document.querySelector('.atlas-section-count')?.textContent;
const noMatch = (): HTMLElement | null => screen.queryByText(t('am.empty.noMatch', { tab: 'books' }));

// A pane that leaves is taken away at once, as it is once its fade ends.
beforeAll(() => { MotionGlobalConfig.skipAnimations = true; });
afterAll(() => { MotionGlobalConfig.skipAnimations = false; });
beforeEach(() => bookProvider.clear());
afterEach(() => { cleanup(); bookProvider.clear(); });

describe('the search of the books\' text on the Books tab', () => {
  it('hands the query and the collection to the provider in one box of the content, asked again in place as the query changes and taken away once cleared', async () => {
    const { app, collection, calls, removed } = await library(true);
    open(app, 'books');
    await waitFor(() => expect(listed()).toBe('2'));

    type('ruins');
    await waitFor(() => expect(calls.at(-1)?.query).toBe('ruins'));
    const host = calls.at(-1)?.host;
    expect(calls.at(-1)?.collectionId).toBe(collection);
    expect(host?.closest('.atlas-asset-manager-content')).toBeTruthy();
    expect(host?.textContent).toBe('In the text: ruins');
    // The book its title names still stands over the box.
    await waitFor(() => expect(listed()).toBe('1'));

    type('ruin');
    await waitFor(() => expect(calls.at(-1)?.query).toBe('ruin'));
    expect(calls.at(-1)?.host).toBe(host);
    expect(host?.isConnected).toBe(true);
    expect(removed).not.toHaveBeenCalled();

    // No title holds it: the text's results stand alone, with no word that nothing matches.
    type('lantern');
    await waitFor(() => expect(calls.at(-1)?.query).toBe('lantern'));
    expect(calls.at(-1)?.host).toBe(host);
    expect(noMatch()).toBeNull();

    type('');
    await waitFor(() => expect(removed).toHaveBeenCalledTimes(1));
    expect(host?.isConnected).toBe(false);
  });

  it('is never asked of a provider that searches no text, whose tab says nothing matches as before', async () => {
    const { app } = await library(false);
    open(app, 'books');
    await waitFor(() => expect(listed()).toBe('2'));
    type('lantern');
    await waitFor(() => expect(noMatch()).toBeTruthy());
    expect(screen.queryByText(/In the text/)).toBeNull();
  });

  it('is asked on the Books tab alone', async () => {
    const { app, calls } = await library(true);
    open(app, 'tokens');
    type('ruins');
    await act(() => new Promise((done) => { window.setTimeout(done, 50); }));
    expect(calls).toHaveLength(0);
  });
});
