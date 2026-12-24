// @vitest-environment jsdom
import React, { createRef, useRef } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { create } from 'zustand';
import { useDialogFocus } from '../../../src/app/onboarding/useDialogFocus';
import { CommandPalette } from '../../../src/app/react/components/CommandPalette';
import { ViewStoreProvider } from '../../../src/app/react/ViewStoreContext';
import { RingPopover } from '../../../src/app/ringPanel/RingPopover';

vi.mock('../../../src/app/react/root/AtlasUIContext', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../../src/app/react/root/AtlasUIContext')>(), useAtlasUI: () => ({ app: {}, view: {} }) }));
vi.mock('../../../src/app/services/PlayerWindowService', () => ({ PlayerWindowService: {} }));
vi.mock('../../../src/app/services/PlayerWindowPresenter', () => ({ presentActiveTab: vi.fn(), openPlayerWindow: vi.fn() }));

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('ResizeObserver', class { observe(): void {} unobserve(): void {} disconnect(): void {} });
  Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
});

const at = { x: 10, y: 10, doc: document };

/** The ring panel of Appearance hangs in the page's body, outside the settings it was opened from. */
describe('the ring panel opened from Appearance', () => {
  it('keeps the settings open while it is used; a press on the map still closes them', () => {
    const toolbar = createRef<HTMLDivElement>();
    const onClose = vi.fn();
    render(
      <ViewStoreProvider store={create(() => ({}))}>
        <div ref={toolbar} />
        <div data-testid="map" />
        <CommandPalette isOpen onClose={onClose} toolbarRef={toolbar} />
        <RingPopover anchor={at} label="Default ring" onClose={() => undefined}><button>Import…</button></RingPopover>
      </ViewStoreProvider>,
    );
    fireEvent.pointerDown(screen.getByText('Import…'));
    vi.advanceTimersByTime(100);
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.pointerDown(screen.getByTestId('map'));
    vi.advanceTimersByTime(100);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('keeps its own keys in the welcome wizard: Escape closes the panel and not the page', () => {
    const closePage = vi.fn();
    const closePanel = vi.fn();
    function Wizard(): React.JSX.Element {
      const page = useRef<HTMLDivElement>(null);
      useDialogFocus(page, closePage);
      return (
        <div ref={page}>
          <button>Next</button>
          <RingPopover anchor={at} label="Default ring" onClose={closePanel}><button>Iron</button><button>Oak</button></RingPopover>
        </div>
      );
    }
    render(<Wizard />);
    const next = screen.getByText('Next');
    const oak = screen.getByText('Oak');
    oak.focus();
    fireEvent.keyDown(oak, { key: 'Tab' });
    expect(document.activeElement).not.toBe(next);
    fireEvent.keyDown(oak, { key: 'Escape' });
    expect(closePanel).toHaveBeenCalledTimes(1);
    expect(closePage).not.toHaveBeenCalled();

    next.focus();
    fireEvent.keyDown(next, { key: 'Escape' });
    expect(closePage).toHaveBeenCalledTimes(1);
  });
});
