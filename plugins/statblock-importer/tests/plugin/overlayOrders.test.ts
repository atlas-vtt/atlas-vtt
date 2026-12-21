// @vitest-environment jsdom
import React, { act } from 'react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { MotionGlobalConfig } from 'framer-motion';
import { Importer } from '../../src/plugin/Importer';
import type { BookOverlay } from '../../src/plugin/BookOverlay';
import type { PlaceInbox } from '../../src/read/placeInbox';
import { fiveE } from '../scanJob/scanFixtures';
import { makeJob } from '../scanJob/scanJobFixtures';
import { atlasStandIn } from '../support/atlasApi';
import type { StandInView } from '../support/atlasStandInViews';
import '../support/panelDom';
import { heldHosts, overlayFor, settle } from './overlaySupport';

// The page a link turned the book's reader to, as `ReaderView` takes it from the panel's inbox.
vi.mock('../../src/ui/panel/BookShell', async () => ({
  BookShell: (await vi.importActual<typeof import('../support/bookShellStandIn')>('../support/bookShellStandIn')).withHeader(({ inbox }: { inbox: PlaceInbox }): React.JSX.Element => {
    const [page, setPage] = React.useState<number | null>(null);
    React.useEffect(() => {
      const take = (): void => {
        const place = inbox.take();
        if (place) setPage(place.page);
      };
      take();
      return inbox.subscribe(take);
    }, [inbox]);
    return React.createElement('p', { className: 'where', 'data-page': page ?? undefined });
  }),
}));

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
beforeAll(() => { MotionGlobalConfig.skipAnimations = true; });
afterAll(() => { MotionGlobalConfig.skipAnimations = false; });

/**
 * Two shows of one book (at pages 1 and 2), its close, its forget, the user bringing the second Atlas view forward, and
 * Atlas answering each show with the host of the view it brought forward.
 */
type Step = 'show1' | 'show2' | 'close' | 'forget' | 'view' | 'host1' | 'host2';
const STEPS: readonly Step[] = ['show1', 'show2', 'close', 'forget', 'view', 'host1', 'host2'];

/** Every order of the steps in which a show comes before its host's answer and the first show before the second. */
function orders(left: readonly Step[] = STEPS): Step[][] {
  if (left.length === 0) return [[]];
  return left.flatMap((step) => orders(left.filter((each) => each !== step)).map((rest) => [step, ...rest]))
    .filter((order) => {
      const at = (step: Step): number => order.indexOf(step);
      return order.length < STEPS.length || (at('show1') < at('show2') && at('show1') < at('host1') && at('show2') < at('host2'));
    });
}

/** The rule: the newest show of a book wins, a close or forget ends every show still waiting, a stale answer changes nothing. */
interface Expected { active: 'v1' | 'v2'; waiting: { readonly show: 1 | 2; readonly view: 'v1' | 'v2' } | null; shown: { readonly view: 'v1' | 'v2'; readonly page: number } | null }

function ruled(order: readonly Step[]): Expected {
  const state: Expected = { active: 'v1', waiting: null, shown: null };
  for (const step of order) {
    if (step === 'show1' || step === 'show2') state.waiting = { show: step === 'show1' ? 1 : 2, view: state.active };
    else if (step === 'close' || step === 'forget') [state.waiting, state.shown] = [null, null];
    else if (step === 'view') state.active = 'v2';
    else if (state.waiting?.show === (step === 'host1' ? 1 : 2)) [state.shown, state.waiting] = [{ view: state.waiting.view, page: state.waiting.show }, null];
  }
  return state;
}

/** The live panel over each view, with the page its reader shows. */
function shownOver(views: Record<'v1' | 'v2', StandInView>): Record<'v1' | 'v2', (string | null)[]> {
  const pages = (view: StandInView): (string | null)[] => [...view.host()?.querySelectorAll<HTMLElement>('.asi-panel .where') ?? []].map((where) => where.dataset.page ?? null);
  return { v1: pages(views.v1), v2: pages(views.v2) };
}

async function run(order: readonly Step[], sha256: string, job: ReturnType<typeof makeJob>['job']): Promise<{ after: unknown; again: unknown }> {
  const stand = atlasStandIn();
  const views = { v1: stand.views.open(), v2: stand.views.open() };
  stand.views.activate(views.v1);
  const hosts = heldHosts(stand);
  const { overlay } = overlayFor([job], 'floating', stand, hosts.views);
  const forget = (into: BookOverlay): Promise<void> => Reflect.apply(Importer.prototype.forgetBook, { bookOverlay: into, opening: new Map(), library: { forget: async () => undefined } }, [sha256]);
  const shows: Promise<void>[] = [];
  for (const step of order) {
    if (step === 'show1' || step === 'show2') shows.push(overlay.show(sha256, { page: step === 'show1' ? 1 : 2, top: 0, rect: null, color: null }));
    else if (step === 'close') act(() => overlay.close(sha256));
    else if (step === 'forget') await act(() => forget(overlay));
    else if (step === 'view') stand.views.activate(views.v2);
    else await hosts.answer(step === 'host1' ? 1 : 2);
    // Obsidian brings a tab forward before the user acts again: the tab a show asked for is the active one by then.
    for (let tick = 0; tick < 8; tick++) await Promise.resolve();
  }
  await act(() => Promise.all(shows));
  await settle();
  const after = { shown: shownOver(views), open: overlay.booksOpen };
  // Shown once more, the book shows the place it is asked to.
  hosts.letGo();
  await act(() => overlay.show(sha256, { page: 7, top: 0, rect: null, color: null }));
  await settle();
  const again = { shown: shownOver(views), open: overlay.booksOpen };
  overlay.closeAll();
  document.body.replaceChildren();
  return { after, again };
}

function wanted(order: readonly Step[], sha256: string): { after: unknown; again: unknown } {
  const { active, shown } = ruled(order);
  const over = (view: 'v1' | 'v2', page: number | null): Record<'v1' | 'v2', (string | null)[]> => ({ v1: view === 'v1' && page !== null ? [String(page)] : [], v2: view === 'v2' && page !== null ? [String(page)] : [] });
  return {
    after: { shown: shown ? over(shown.view, shown.page) : over('v1', null), open: shown ? [sha256] : [] },
    again: { shown: over(active, 7), open: [sha256] },
  };
}

describe('a book shown, closed and forgotten while Atlas brings its views forward, in every order', () => {
  it('shows the newest show\'s place over the view it asked for, keeps nothing a stale or closed show asked for, and shows the next place asked', async () => {
    const { job } = makeJob([fiveE(1, 'Aboleth')], 8);
    const wrong: string[] = [];
    for (const order of orders()) {
      const got = await run(order, job.sha256, job);
      const want = wanted(order, job.sha256);
      if (JSON.stringify(got) !== JSON.stringify(want)) wrong.push(`${order.join(' ')}: ${JSON.stringify(got)} wanted ${JSON.stringify(want)}`);
    }
    expect(wrong).toEqual([]);
    job.dispose();
  }, 120_000);
});
