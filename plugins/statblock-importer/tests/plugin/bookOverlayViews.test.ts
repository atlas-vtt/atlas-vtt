// @vitest-environment jsdom
import React, { act } from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { MotionGlobalConfig } from 'framer-motion';
import type { PlaceInbox } from '../../src/read/placeInbox';
import { usePanel } from '../../src/ui/panel/PanelContext';
import { fiveE } from '../scanJob/scanFixtures';
import { makeJob } from '../scanJob/scanJobFixtures';
import '../support/panelDom';
import { button, overlayFor, panels, readerPages, settle } from './overlaySupport';

/**
 * A book in several views over Atlas's view: each a panel of its own on the book's one session, the further ones named
 * with their number while the book shows more than one, at most three; the book's card goes to the view used last, the
 * book's own closing hands its part to the next, and closing the book closes them all.
 */

// The book's screens stand in for the shell: the page a place turned each view to, and which view it is.
vi.mock('../../src/ui/panel/BookShell', async () => ({
  BookShell: (await vi.importActual<typeof import('../support/bookShellStandIn')>('../support/bookShellStandIn')).withHeader(({ inbox }: { inbox: PlaceInbox }): React.JSX.Element => {
    const { view, kept } = usePanel();
    const [page, setPage] = React.useState<number | null>(null);
    const [start] = React.useState(kept?.page ?? null);
    React.useEffect(() => {
      const take = (): void => {
        const place = inbox.take();
        if (!place) return;
        setPage(place.page);
        // As the shell writes the page its view shows.
        if (kept) kept.page = place.page;
      };
      take();
      return inbox.subscribe(take);
    }, [inbox, kept]);
    return React.createElement('p', { className: 'where', 'data-page': page ?? undefined, 'data-start': start ?? undefined, 'data-view': view?.number, 'data-keeps': view?.choices.keepsBook }, 'read');
  }),
}));

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
beforeAll(() => { MotionGlobalConfig.skipAnimations = true; });
afterAll(() => { MotionGlobalConfig.skipAnimations = false; });
afterEach(() => document.body.replaceChildren());

const names = (): (string | null)[] => panels().map((panel) => panel.frame.getAttribute('aria-label'));
const keeping = (): (string | null)[] => [...document.querySelectorAll('.asi-panel .where')].map((each) => each.getAttribute('data-keeps'));
const PLACE = { page: 5, top: null, rect: null, color: null };
const starts = (): (string | null)[] => [...document.querySelectorAll<HTMLElement>('.asi-panel .where')].map((each) => each.dataset.start ?? null);

describe('a book in several views', () => {
  it('opens a further view at a place, named with its number, the book\'s own view keeping the book, three at most', async () => {
    const { job } = makeJob([fiveE(1, 'Aboleth')], 8);
    const { overlay } = overlayFor([job]);
    await overlay.show(job.sha256);
    await settle();
    const opened = overlay.openView(job.sha256, PLACE);
    await settle();
    const two = [names(), readerPages(), keeping()];
    const third = overlay.openView(job.sha256, PLACE);
    await settle();
    const fourth = overlay.openView(job.sha256, PLACE);
    await settle();
    expect([opened, two, third, fourth, panels().length, overlay.booksOpen]).toEqual([true, [['Deep Dwellers', 'Deep Dwellers · 2'], [null, '5'], ['true', 'false']], true, false, 3, [job.sha256]]);
    job.dispose();
  });

  it('may open another view only while one shows the book and it has fewer than three, which starts at the page of the view used last', async () => {
    const { job } = makeJob([fiveE(1, 'Aboleth')], 8);
    const { overlay } = overlayFor([job]);
    const none = overlay.canOpenView(job.sha256);
    await overlay.show(job.sha256, { ...PLACE, page: 3 });
    await settle();
    const one = overlay.canOpenView(job.sha256);
    overlay.openView(job.sha256, PLACE);
    await settle();
    const two = overlay.canOpenView(job.sha256);
    const [first] = panels();
    act(() => { first!.frame.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); });
    const third = overlay.openView(job.sha256, null);
    await settle();
    expect([none, one, two, third, overlay.canOpenView(job.sha256), starts()]).toEqual([false, true, true, true, false, [null, '5', '3']]);
    job.dispose();
  });

  it('hands the book to the next view as its own view closes, shows the book in the view used last, and closes every view with the book', async () => {
    const { job } = makeJob([fiveE(1, 'Aboleth')], 8);
    const { overlay } = overlayFor([job]);
    await overlay.show(job.sha256);
    await settle();
    overlay.openView(job.sha256, PLACE);
    await settle();
    const [first] = panels();
    act(() => button(first!.frame, 'Close (W)').click());
    await settle();
    const left = [names(), keeping()];
    await overlay.show(job.sha256);
    await settle();
    const shown = panels().length;
    overlay.close(job.sha256);
    await settle();
    expect([left, shown, panels().length, overlay.booksOpen]).toEqual([[['Deep Dwellers'], ['true']], 1, 0, []]);
    job.dispose();
  });
});
