// @vitest-environment jsdom
import React, { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MotionGlobalConfig } from 'framer-motion';
import { PROVIDER_ID } from '../../src/atlas/bookProvider';
import type { PlaceInbox } from '../../src/read/placeInbox';
import { fiveE } from '../scanJob/scanFixtures';
import { makeJob } from '../scanJob/scanJobFixtures';
import { atlasStandIn } from '../support/atlasApi';
import '../support/panelDom';
import { heldHosts, overlayFor, panels, settle } from './overlaySupport';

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
afterEach(() => {
  MotionGlobalConfig.skipAnimations = false;
  document.body.replaceChildren();
});

/** The page each mounted reader of the book's panels over `host` was turned to; `null` for one no link turned. */
const readersOver = (host: HTMLElement | null): (string | null)[] => [...host?.querySelectorAll<HTMLElement>('.asi-panel .where') ?? []].map((where) => where.dataset.page ?? null);

describe('a book\'s page in its panel over Atlas\'s view', () => {
  it('is named as Atlas named the book while the panel waited for Atlas\'s view', async () => {
    MotionGlobalConfig.skipAnimations = true;
    const { job } = makeJob([fiveE(1, 'Aboleth')], 8);
    const stand = atlasStandIn();
    const hosts = heldHosts(stand);
    const { overlay, importer } = overlayFor([job], 'floating', stand, hosts.views);
    const showing = overlay.show(job.sha256);
    act(() => importer.atlasNames.set([{ id: job.sha256, name: 'My bestiary', provider: PROVIDER_ID, collectionId: 'c1' }]));
    await hosts.answer(1);
    await act(() => showing);
    await settle();
    const [shown] = panels();
    expect([shown?.frame.getAttribute('aria-label'), shown?.host.querySelector('.asi-scan__file')?.textContent]).toEqual(['My bestiary', 'My bestiary']);
    job.dispose();
  });

  it('shown again while Atlas renames the book and its cover is drawn, shows the name and cover as they are then', async () => {
    MotionGlobalConfig.skipAnimations = true;
    const { job } = makeJob([fiveE(1, 'Aboleth')], 8);
    const stand = atlasStandIn();
    const hosts = heldHosts(stand);
    const { overlay, importer } = overlayFor([job], 'floating', stand, hosts.views);
    let drawn = false;
    const covers = new Set<() => void>();
    Object.assign(importer.covers, {
      getSnapshot: () => new Set(drawn ? [job.sha256] : []),
      subscribe: (listener: () => void) => { covers.add(listener); return () => covers.delete(listener); },
    });
    const first = overlay.show(job.sha256);
    await hosts.answer(1);
    await act(() => first);
    const again = overlay.show(job.sha256);
    act(() => {
      importer.atlasNames.set([{ id: job.sha256, name: 'My bestiary', provider: PROVIDER_ID, collectionId: 'c1' }]);
      drawn = true;
      for (const listener of covers) listener();
    });
    await hosts.answer(2);
    await act(() => again);
    await settle();
    act(() => panels()[0]?.frame.querySelector<HTMLButtonElement>('.asi-panel__buttons button')?.click());
    await settle();
    const card = document.querySelector('.asi-stash__card');
    expect([card?.querySelector('.asi-stash__face')?.getAttribute('aria-label'), card?.querySelector('img')?.getAttribute('src')]).toEqual(['My bestiary', `app://covers/${job.sha256}.png`]);
    job.dispose();
  });

  it('takes the place a link asks for over the view it moved to, while its page over the view before is still leaving', async () => {
    // The page before leaves with the panel's exit motion, and stays mounted until it ends.
    MotionGlobalConfig.skipAnimations = false;
    const { job } = makeJob([fiveE(1, 'Aboleth')], 8);
    const { overlay, stand } = overlayFor([job]);
    await overlay.show(job.sha256);
    await settle();
    const before = stand.overlay();
    stand.views.open();
    await act(() => overlay.show(job.sha256, { page: 5, top: 0, rect: null, color: null }));
    expect([readersOver(before), readersOver(stand.overlay())]).toEqual([[null], ['5']]);
    job.dispose();
  });
});
