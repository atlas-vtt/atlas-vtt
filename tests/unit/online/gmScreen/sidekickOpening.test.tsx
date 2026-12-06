// @vitest-environment jsdom
import { MotionGlobalConfig } from 'framer-motion';
import { act, cleanup, screen } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setGmScreenHost } from '../../../../src/app/online/gmScreen/gmScreenSlot.ts';
import { openSidekick, sidekickAvailable } from '../../../../src/app/online/gmScreen/openSidekick.ts';
import { sidekickCommand } from '../../../../src/app/react/components/command-palette/sidekickCommand';
import { hosted, shown } from './controlRig.tsx';
import { RelaySocket, sessionRig } from './sessionRig.ts';

beforeAll(() => {
  MotionGlobalConfig.skipAnimations = true;
});
afterAll(() => {
  MotionGlobalConfig.skipAnimations = false;
});
beforeEach(() => {
  RelaySocket.all = [];
});
afterEach(() => {
  cleanup();
  setGmScreenHost(null);
});

const panelShown = (): boolean => screen.queryByRole('dialog', { name: 'Sidekick' }) !== null;

/** A map view's store, which says whether its DM screen is open. */
function mapStore(): { getState: () => { isDMScreenOpen: boolean; setDMScreenOpen: (open: boolean) => void } } {
  const state = { isDMScreenOpen: false, setDMScreenOpen: (open: boolean): void => { state.isDMScreenOpen = open; } };
  return { getState: () => state };
}

describe('opening Sidekick from outside the DM screen', () => {
  it('is offered only while online play is loaded', async () => {
    expect(sidekickAvailable()).toBe(false);
    await hosted(sessionRig().session);
    expect(sidekickAvailable()).toBe(true);
  });

  it('opens the DM screen, whose control then shows its panel', async () => {
    const store = mapStore();
    openSidekick(store);
    expect(store.getState().isDMScreenOpen).toBe(true);
    await shown();
    expect(panelShown()).toBe(true);
  });

  it('shows the panel of a DM screen that is open already, and only once for each time it is asked', async () => {
    await shown();
    expect(panelShown()).toBe(false);
    act(() => openSidekick(mapStore()));
    expect(panelShown()).toBe(true);
    cleanup();
    await shown();
    expect(panelShown(), 'a DM screen opened later shows its control closed').toBe(false);
  });

  it('is an entry of Atlas\'s palette that opens it and closes the palette', () => {
    const open = vi.fn();
    const close = vi.fn();
    const entry = sidekickCommand(open, close);
    expect(entry).toMatchObject({ id: 'open-sidekick', label: 'Open Sidekick', section: 'tools' });
    expect(entry.keywords).toEqual(expect.arrayContaining(['sidekick', 'phone', 'qr']));
    entry.action?.();
    expect(open).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(1);
  });
});
