import { act } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { setGmScreenHost } from '../../src/app/online/gmScreen/gmScreenSlot.ts';
import { accountRig } from '../unit/online/gm/accountRig.ts';
import { handTimers, scriptedSession, shot } from './gmScreenRig.ts';
import { ATLAS, openSoundTab, seedMoods, type SoundTab } from './sound/soundTabHarness';

// Statblocks reach Node's `events` through the token link service, which a browser test cannot import; this file is about the page beside them.
vi.mock('../../src/app/react/components/dm-screen/DMStatblocksPane', async () => {
  const { createElement } = await import('react');
  return { DMStatblocksPane: () => createElement('div', { className: 'atlas-dm-statblocks-section' }) };
});
vi.mock('../../src/app/react/components/dm-screen/useDMScreenStatblocks', () => ({ useDMScreenStatblocks: () => ({ statblocks: new Map(), loading: false }) }));

const viewport = document.createElement('div');
let tab: SoundTab | null = null;

afterEach(() => {
  tab?.unmount();
  tab = null;
  setGmScreenHost(null);
  viewport.remove();
});

it('Sidekick\'s panel lies over the Sound page, the heads of its library included', async () => {
  await page.viewport(1100, 800);
  viewport.style.cssText = 'position: absolute; inset: 0; contain: strict; overflow: hidden';
  document.body.append(viewport);
  tab = await openSoundTab(ATLAS, viewport);
  seedMoods(tab);
  const account = accountRig('bearer-token');
  await account.control.refresh();
  act(() => setGmScreenHost({ session: scriptedSession(handTimers()).session, account: account.control }));
  await userEvent.click(document.querySelector<HTMLElement>('.atlas-gm-screen-control__button')!);
  await expect.poll(() => document.querySelector('.atlas-gm-screen-panel')).not.toBeNull();
  await shot('over-sound-page', viewport);

  const panel = document.querySelector<HTMLElement>('.atlas-gm-screen-panel')!;
  const under = panel.getBoundingClientRect();
  const heads = document.querySelector('.atlas-sound-lib__colheads')!.getBoundingClientRect();
  const middle = heads.top + heads.height / 2;
  expect(heads.left).toBeLessThan(under.right - 20);
  expect(middle).toBeGreaterThan(under.top);
  expect(middle).toBeLessThan(under.bottom);
  for (let x = Math.max(heads.left, under.left) + 10; x < under.right - 5; x += 10) {
    expect(document.elementFromPoint(x, middle)?.closest('.atlas-gm-screen-panel'), `at ${x}`).toBe(panel);
  }
});
