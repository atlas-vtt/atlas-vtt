// @vitest-environment jsdom
import React, { act } from 'react';
import { Platform, WorkspaceLeaf, type App } from 'obsidian';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { MotionGlobalConfig } from 'framer-motion';
import type { PlaceInbox } from '../../src/read/placeInbox';
import type { BookOverlay } from '../../src/plugin/BookOverlay';
import { BookWindows } from '../../src/plugin/bookWindows';
import { BOOK_WINDOW_VIEW, BookWindowView } from '../../src/plugin/BookWindowView';
import { usePanel } from '../../src/ui/panel/PanelContext';
import { fiveE } from '../scanJob/scanFixtures';
import { makeJob } from '../scanJob/scanJobFixtures';
import '../support/panelDom';
import { button, overlayFor, panels, settle } from './overlaySupport';

/** What the book's view drew: the page a link turned it to, and the tool the view started with. */
vi.mock('../../src/ui/panel/BookShell', async () => ({
  BookShell: (await vi.importActual<typeof import('../support/bookShellStandIn')>('../support/bookShellStandIn')).withHeader(({ inbox }: { inbox: PlaceInbox }): React.JSX.Element => {
    const { kept } = usePanel();
    const [page, setPage] = React.useState<number | null>(null);
    const [tool] = React.useState(kept?.tool ?? null);
    React.useEffect(() => {
      const take = (): void => {
        const place = inbox.take();
        if (place) setPage(place.page);
      };
      take();
      return inbox.subscribe(take);
    }, [inbox]);
    return React.createElement('p', { className: 'where', 'data-page': page ?? undefined, 'data-tool': tool ?? undefined }, 'read');
  }),
}));

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
beforeAll(() => {
  MotionGlobalConfig.skipAnimations = true;
  // Obsidian gives every element its window.
  Object.defineProperty(HTMLElement.prototype, 'win', { configurable: true, get: () => window });
  Object.defineProperty(HTMLElement.prototype, 'empty', { configurable: true, value(this: HTMLElement) { this.replaceChildren(); } });
});
afterAll(() => { MotionGlobalConfig.skipAnimations = false; });
afterEach(() => {
  document.body.replaceChildren();
  Platform.isDesktopApp = true;
});

/** Obsidian's workspace as far as the books' windows use it: each pop-out a leaf whose view is a book's window, in this document. */
function popouts(app: App, windows: () => BookWindows): { readonly leaves: WorkspaceLeaf[]; readonly revealed: WorkspaceLeaf[] } {
  const leaves: WorkspaceLeaf[] = [];
  const revealed: WorkspaceLeaf[] = [];
  const open = (): WorkspaceLeaf => {
    const leaf = new WorkspaceLeaf();
    const view = new BookWindowView(leaf, windows());
    document.body.append(view.containerEl);
    view.containerEl.append(view.contentEl);
    Object.assign(leaf, {
      view,
      setViewState: async ({ type, state }: { type: string; state: unknown }) => {
        if (type === BOOK_WINDOW_VIEW) await view.setState(state, { history: false });
      },
      detach: () => {
        leaves.splice(leaves.indexOf(leaf), 1);
        void Reflect.apply(Reflect.get(view, 'onClose') as () => Promise<void>, view, []);
        view.containerEl.remove();
      },
    });
    leaves.push(leaf);
    return leaf;
  };
  Object.assign(app.workspace, {
    openPopoutLeaf: open,
    revealLeaf: async (leaf: WorkspaceLeaf) => { revealed.push(leaf); },
    getLeavesOfType: () => [...leaves],
  });
  return { leaves, revealed };
}

/** A book's overlay over Atlas's view with windows of their own. */
function windowed(jobs: Parameters<typeof overlayFor>[0]): { overlay: BookOverlay; windows: BookWindows; leaves: WorkspaceLeaf[]; revealed: WorkspaceLeaf[] } {
  const { overlay, app, importer } = overlayFor(jobs);
  let windows: BookWindows | null = null;
  const { leaves, revealed } = popouts(app, () => windows!);
  windows = new BookWindows(app, { overlay, library: importer.library });
  overlay.useWindows(windows);
  return { overlay, windows, leaves, revealed };
}

/** Until the window's page is mounted: a frame after the library answers. */
const mounted = (): Promise<void> => act(() => new Promise<void>((resolve) => { window.setTimeout(resolve, 40); }));

const pageIn = (leaf: WorkspaceLeaf | undefined): HTMLElement | null => (leaf?.view as BookWindowView | undefined)?.contentEl.querySelector('.where') ?? null;

describe('a book in a window of its own', () => {
  it('moves there from its panel by the panel\'s button, the panel closing, and shows its page there', async () => {
    const { job } = makeJob([fiveE(1, 'Aboleth')], 8);
    const { overlay, leaves } = windowed([job]);
    await overlay.show(job.sha256);
    await settle();
    act(() => button(panels()[0]!.frame, 'Open in new window').click());
    await mounted();
    expect([panels().map((panel) => panel.frame.dataset.place), leaves.length, pageIn(leaves[0])?.textContent]).toEqual([[], 1, 'read']);
    expect([(leaves[0]?.view as BookWindowView).getState().sha256, overlay.booksOpen]).toEqual([job.sha256, [job.sha256]]);
    job.dispose();
  });

  it('comes to the front when the book is shown again, a link\'s place going to its page there', async () => {
    const { job } = makeJob([fiveE(1, 'Aboleth')], 8);
    const { overlay, windows, leaves, revealed } = windowed([job]);
    windows.open(job.sha256);
    await mounted();
    await overlay.show(job.sha256, { page: 5, top: null, rect: null, color: null });
    await settle();
    expect([panels().length, revealed.length, pageIn(leaves[0])?.dataset.page]).toEqual([0, 1, '5']);
    job.dispose();
  });

  it('goes back over the Atlas view by its window\'s button, its window closing and its panel opening', async () => {
    const { job } = makeJob([fiveE(1, 'Aboleth')], 8);
    const { overlay, windows, leaves } = windowed([job]);
    windows.open(job.sha256);
    await mounted();
    const kept = (pageIn(leaves[0])!.closest('.asi-book-window') as HTMLElement);
    act(() => button(kept, 'Back to Atlas').click());
    await settle();
    expect([leaves.length, panels().map((panel) => panel.frame.dataset.place)]).toEqual([0, ['floating']]);
    expect(overlay.booksOpen).toEqual([job.sha256]);
    job.dispose();
  });

  it('closes a window of a book the library does not hold, and a second window of one book', async () => {
    const { job } = makeJob([fiveE(1, 'Aboleth')], 8);
    const { windows, leaves } = windowed([job]);
    windows.open('d'.repeat(64));
    windows.open(job.sha256);
    await mounted();
    const second = Object.assign(new WorkspaceLeaf(), { detach: vi.fn() });
    await new BookWindowView(second, windows).setState({ sha256: job.sha256 }, { history: false });
    expect([leaves.length, pageIn(leaves[0])?.textContent, second.detach.mock.calls.length]).toEqual([1, 'read', 1]);
    job.dispose();
  });

  it('is offered by no button where Obsidian has no windows of their own', async () => {
    const { job } = makeJob([fiveE(1, 'Aboleth')], 8);
    Platform.isDesktopApp = false;
    const { overlay } = windowed([job]);
    await overlay.show(job.sha256);
    await settle();
    expect(() => button(panels()[0]!.frame, 'Open in new window')).toThrow();
    job.dispose();
  });

  it('detaches a further view restored on restart, while one opened in this session mounts', async () => {
    const { job } = makeJob([fiveE(1, 'Aboleth')], 8);
    const { windows, leaves } = windowed([job]);
    const restored = Object.assign(new WorkspaceLeaf(), { detach: vi.fn() });
    await new BookWindowView(restored, windows).setState({ sha256: job.sha256, view: 2 }, { history: false });
    windows.open(`${job.sha256}~2`);
    await mounted();
    expect([restored.detach.mock.calls.length, leaves.length, (leaves[0]?.view as BookWindowView).getState().view, pageIn(leaves[0])?.textContent]).toEqual([1, 1, 2, 'read']);
    job.dispose();
  });
});
