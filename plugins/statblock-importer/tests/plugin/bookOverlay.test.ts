// @vitest-environment jsdom
import React, { act } from 'react';
import { App } from 'obsidian';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { MotionGlobalConfig } from 'framer-motion';
import { PanelLayers } from '../../src/panels/PanelLayers';
import { PlaceInbox } from '../../src/read/placeInbox';
import { BookOverlay, type OverlayImporter } from '../../src/plugin/BookOverlay';
import { KEEP_OPEN_MS } from '../../src/plugin/bookRests';
import { usePanel } from '../../src/ui/panel/PanelContext';
import type { ScanKeys } from '../../src/ui/read/scanKeys';
import { useExtractionStateOr } from '../../src/ui/scan/useExtraction';
import { atlasWith, fiveE } from '../scanJob/scanFixtures';
import { makeJob, settled } from '../scanJob/scanJobFixtures';
import '../support/panelDom';
import { unloadAfterTest } from '../support/unloadAfterTest';
import { button, overlayFor, panels, press, readerPages, settle } from './overlaySupport';

/** The book's keys and inbox as its screens get them, for the test to draw with as the book view would. */
const given: { keys: ScanKeys | null; inbox: PlaceInbox | null } = { keys: null, inbox: null };

// The book's own screens need a laid out page: its header, the screen its job is on, how far its reading is, and the
// page a link turned its reader to (taken from the inbox as `ReaderView` takes it) are what count here.
vi.mock('../../src/ui/panel/BookShell', async () => ({
  BookShell: (await vi.importActual<typeof import('../support/bookShellStandIn')>('../support/bookShellStandIn')).withHeader(({ inbox }: { inbox: PlaceInbox }): React.JSX.Element => {
    given.keys = usePanel().keys;
    given.inbox = inbox;
    const where = useExtractionStateOr((state) => (state.phase.kind === 'reading' ? `reading page ${state.phase.page}` : state.step), 'read');
    const [page, setPage] = React.useState<number | null>(null);
    React.useEffect(() => {
      const take = (): void => {
        const place = inbox.take();
        if (place) setPage(place.page);
      };
      take();
      return inbox.subscribe(take);
    }, [inbox]);
    return React.createElement('p', { className: 'where', 'data-page': page ?? undefined }, where);
  }),
}));

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
beforeAll(() => { MotionGlobalConfig.skipAnimations = true; });
afterAll(() => { MotionGlobalConfig.skipAnimations = false; });

afterEach(() => {
  document.body.replaceChildren();
  given.keys = null;
  given.inbox = null;
});


describe('a book opened over Atlas\'s view', () => {
  it('is shown in a panel of its own in the layer Atlas lays over its view, under its title, in the importer\'s scope, the asset manager closed first', async () => {
    const { job } = makeJob([fiveE(1, 'Aboleth')], 8);
    const { overlay, stand } = overlayFor([job]);
    await overlay.show(job.sha256);
    await settle();
    const [shown] = panels();
    expect(stand.overlay()?.contains(shown?.frame ?? null)).toBe(true);
    expect([shown?.frame.getAttribute('aria-label'), shown?.host.dataset.atlasPanel, stand.closes.count]).toEqual(['Deep Dwellers', 'floating', 1]);
    expect(shown?.host.classList.contains('asi-importer')).toBe(true);
    expect(shown?.host.querySelector('.where')?.textContent).not.toBe('');
    expect(overlay.booksOpen).toEqual([job.sha256]);
    job.dispose();
  });

  it('shows nothing where Atlas has no views (the importer says why) and keeps persisted stash entries intact', async () => {
    const { job } = makeJob([fiveE(1, 'Aboleth')], 8);
    const app = new App();
    const importer = { library: { getSnapshot: () => ({ loaded: true, books: [] }) } } as unknown as OverlayImporter;
    const overlay = unloadAfterTest(new BookOverlay(app, importer, new PanelLayers(app, () => atlasWith({}))));
    const stash = { stashed: vi.fn(), shown: vi.fn(), closed: vi.fn(), forgot: vi.fn() };
    overlay.useStash(stash);
    await overlay.show(job.sha256);
    expect([panels(), overlay.booksOpen]).toEqual([[], []]);
    expect(stash.shown).not.toHaveBeenCalled();

    const focus = vi.fn();
    overlay.useWindows({ available: () => true, has: (key) => key === job.sha256, open: vi.fn(), focus, close: vi.fn(), release: vi.fn() });
    await overlay.show(job.sha256);
    expect(stash.shown).toHaveBeenCalledWith(job.sha256);
    expect(focus).toHaveBeenCalledWith(job.sha256);
    job.dispose();
  });

  it('goes into the stash and comes back from it, the page mounted all along; shown again, it is the same panel, and another book gets its own', async () => {
    const { job } = makeJob([fiveE(1, 'Aboleth')], 8);
    const other = makeJob([fiveE(2, 'Basilisk')], 8, { sha256: 'c'.repeat(64) }).job;
    const { overlay } = overlayFor([job, other]);
    await overlay.show(job.sha256);
    await settle();
    const [first] = panels();
    act(() => button(first!.frame, 'Stash (M)').click());
    expect([first?.frame.dataset.place, first?.host.querySelector('.where') !== null]).toEqual(['stashed', true]);
    const stash = document.querySelector<HTMLElement>('.asi-stash')!;
    act(() => button(stash, 'Deep Dwellers').click());
    expect(first?.frame.dataset.place).toBe('floating');
    act(() => button(first!.frame, 'Stash (M)').click());
    await overlay.show(job.sha256);
    expect([panels().length, first?.frame.dataset.place]).toEqual([1, 'floating']);
    await overlay.show(other.sha256);
    expect(panels().map((panel) => panel.frame.getAttribute('aria-label'))).toHaveLength(2);
    expect(overlay.booksOpen).toEqual([job.sha256, other.sha256]);
    job.dispose();
    other.dispose();
  });

  it('gives the keys back to the map once its panel goes into the stash with focus in it, and takes them again when it comes back', async () => {
    const { job } = makeJob([fiveE(1, 'Aboleth')], 8);
    const { overlay, app } = overlayFor([job]);
    const pushed = (): number => (app.keymap as unknown as { scopes: unknown[] }).scopes.length;
    await overlay.show(job.sha256);
    await settle();
    const [shown] = panels();
    expect([shown?.frame.contains(document.activeElement), pushed()]).toEqual([true, 1]);
    act(() => button(shown!.frame, 'Stash (M)').click());
    expect([document.activeElement, pushed()]).toEqual([document.body, 0]);
    await overlay.show(job.sha256);
    expect([shown?.frame.dataset.place, pushed()]).toEqual(['floating', 1]);
    job.dispose();
  });

  it('is named in its panel, its header and its stash card as Atlas\'s library names the book, and follows a new name Atlas lists', async () => {
    const { job } = makeJob([fiveE(1, 'Aboleth')], 8);
    const { overlay, importer } = overlayFor([job]);
    await overlay.show(job.sha256);
    await settle();
    const [shown] = panels();
    const names = (): (string | null | undefined)[] => [shown?.frame.getAttribute('aria-label'), shown?.host.querySelector('.asi-scan__file')?.textContent];
    expect(names()).toEqual(['Deep Dwellers', 'Deep Dwellers']);
    act(() => importer.atlasNames.set([{ id: job.sha256, name: 'My bestiary', provider: 'atlas-books', collectionId: 'c1' }]));
    expect(names()).toEqual(['My bestiary', 'My bestiary']);
    act(() => button(shown!.frame, 'Stash (M)').click());
    expect(document.querySelector('.asi-stash__face')?.getAttribute('aria-label')).toBe('My bestiary');
    job.dispose();
  });

  it('goes with Atlas\'s view, every panel and the layer with it', async () => {
    const { job } = makeJob([fiveE(1, 'Aboleth')], 8);
    const { overlay, stand } = overlayFor([job]);
    await overlay.show(job.sha256);
    await settle();
    const host = stand.overlay();
    expect(host?.querySelector('.asi-panel-layer')).not.toBeNull();
    act(() => stand.closeView());
    expect([host?.querySelector('.asi-panel-layer') ?? null, overlay.booksOpen, given.inbox !== null]).toEqual([null, [], true]);
    job.dispose();
  });

  it('keeps the PDF\'s worker while its panel is stashed, and lets it go a while after the panel closes', async () => {
    const { job } = makeJob([fiveE(1, 'Aboleth')], 8);
    const rest = vi.spyOn(job, 'rest');
    const { overlay } = overlayFor([job]);
    await overlay.show(job.sha256);
    await settle();
    const [shown] = panels();
    act(() => button(shown!.frame, 'Stash (M)').click());
    expect(rest).not.toHaveBeenCalled();
    act(() => button(shown!.frame, 'Close (W)').click());
    expect(overlay.booksOpen).toEqual([]);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      // The panel goes as its exit motion ends at the start of the wait; count the worker's wait from there.
      await act(async () => { await vi.advanceTimersByTimeAsync(50); });
      vi.advanceTimersByTime(KEEP_OPEN_MS - 51);
      expect(rest).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(rest).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
    job.dispose();
  });

  it('keeps the PDF\'s worker for a book shown again soon after its panel closed', async () => {
    const { job } = makeJob([fiveE(1, 'Aboleth')], 8);
    const rest = vi.spyOn(job, 'rest');
    const { overlay } = overlayFor([job]);
    await overlay.show(job.sha256);
    await settle();
    act(() => button(panels()[0]!.frame, 'Close (W)').click());
    await settle();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      vi.advanceTimersByTime(KEEP_OPEN_MS / 2);
      await overlay.show(job.sha256);
      vi.advanceTimersByTime(KEEP_OPEN_MS);
      expect(rest).not.toHaveBeenCalled();
      expect(overlay.booksOpen).toEqual([job.sha256]);
    } finally {
      vi.useRealTimers();
    }
    job.dispose();
  });

  it('hands a link\'s place to the book\'s reader, in a panel open already too', async () => {
    const { job } = makeJob([fiveE(1, 'Aboleth')], 8);
    const { overlay } = overlayFor([job]);
    const place = { page: 3, top: 500, rect: null, color: null };
    await overlay.show(job.sha256, place);
    await settle();
    expect(readerPages()).toEqual(['3']);
    await overlay.show(job.sha256, { ...place, page: 5 });
    await settle();
    expect(readerPages()).toEqual(['5']);
    job.dispose();
  });

  it('hands a link\'s place to the reader of the panel that shows, when the book\'s panel moves over another of Atlas\'s views', async () => {
    const { job } = makeJob([fiveE(1, 'Aboleth')], 8);
    const { overlay, stand } = overlayFor([job]);
    await overlay.show(job.sha256);
    await settle();
    const first = stand.overlay();
    stand.views.open();
    await overlay.show(job.sha256, { page: 5, top: 500, rect: null, color: null });
    await settle();
    expect([first?.isConnected, first?.querySelector('.asi-panel'), stand.overlay()?.querySelectorAll('.asi-panel').length]).toEqual([true, null, 1]);
    expect([readerPages(), overlay.booksOpen]).toEqual([['5'], [job.sha256]]);
    job.dispose();
  });

  it('closes on its Library button and shows the books on Atlas\'s Books tab', async () => {
    const { overlay, importer } = overlayFor([null]);
    // No job opens for the book: it shows its missing PDF, with the way back to the books.
    await overlay.show('a'.repeat(64));
    await settle();
    const books = panels()[0]?.host.querySelector<HTMLButtonElement>('.asi-library-missing button');
    expect(books?.textContent).toBe('Books');
    act(() => books?.click());
    expect(importer.openBooks).toHaveBeenCalledOnce();
    expect(overlay.booksOpen).toEqual([]);
    await settle();
    expect(panels()).toEqual([]);
  });

  it('lets go of a square being drawn on Escape before Escape closes the book over the whole view', async () => {
    const { job } = makeJob([fiveE(1, 'Aboleth')], 8);
    const { overlay, app } = overlayFor([job], 'full');
    await overlay.show(job.sha256);
    await settle();
    let letGo = 0;
    // The book view draws a square and takes Escape for it, as `BookView` does.
    const drawing = given.keys?.useEscape(() => {
      letGo += 1;
      drawing?.();
      return true;
    });
    press(app, 'Escape');
    expect([letGo, overlay.booksOpen]).toEqual([1, [job.sha256]]);
    press(app, 'Escape');
    expect([letGo, overlay.booksOpen]).toEqual([1, []]);
    job.dispose();
  });

  it('leaves Escape to the book while it floats', async () => {
    const { job } = makeJob([fiveE(1, 'Aboleth')], 8);
    const { overlay, app } = overlayFor([job]);
    await overlay.show(job.sha256);
    await settle();
    press(app, 'Escape');
    expect(overlay.booksOpen).toEqual([job.sha256]);
    job.dispose();
  });

  it('goes on reading while closed, and shows the reading as far as it got when opened again', async () => {
    let release = (): void => undefined;
    const wait = new Promise<void>((resolve) => { release = resolve; });
    const { job } = makeJob([fiveE(1, 'Aboleth'), fiveE(6, 'Basilisk')], 8, { gate: { page: 3, wait } });
    const { overlay } = overlayFor([job]);
    const extraction = job.extract();
    extraction.start({ kind: 'template', templateId: 'builtin:5e-2024-monster' });
    await settled(extraction, (state) => state.phase.kind === 'reading' && state.phase.page === 3);
    await overlay.show(job.sha256);
    await settle();
    expect(panels()[0]?.host.querySelector('.where')?.textContent).toBe('reading page 3');

    act(() => button(panels()[0]!.frame, 'Close (W)').click());
    await settle();
    expect(extraction.store.getState().phase.kind).toBe('reading');
    release();
    // A finished reading opens the book.
    const done = await settled(extraction, (state) => state.step === 'book');
    expect(done.statblocks.map((statblock) => statblock.page)).toEqual([1, 6]);

    await overlay.show(job.sha256);
    await settle();
    expect(panels()[0]?.host.querySelector('.where')?.textContent).toBe('book');
    job.dispose();
  });
});
