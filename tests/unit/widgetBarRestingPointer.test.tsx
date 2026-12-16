// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { createViewAtlasStore } from '../../src/app/storeFactory';
import { AtlasUIContext } from '../../src/app/react/root/AtlasUIContext';
import { ResponsiveWidgetBar } from '../../src/app/react/components/ResponsiveWidgetBar';
import type { CounterWidget } from '../../src/app/types/widgetTypes';

const fear: CounterWidget = {
  id: 'fear', type: 'counter', label: 'Fear', icon: 'skull',
  visible: true, visibleToPlayers: true, value: 0, order: 0,
};

function renderBar(): void {
  const { app } = createInMemoryApp();
  const store = createViewAtlasStore(app, 'map');
  store.getState().setPersistenceEnabled(false);
  store.setState({ widgetSettings: { ...store.getState().widgetSettings, widgets: { fear } } });
  render(
    <AtlasUIContext.Provider value={{ app, view: null, pixiApp: null, renderer: null }}>
      <ResponsiveWidgetBar store={store} viewId="map" />
    </AtlasUIContext.Provider>,
  );
}

const bar = (): Element => document.querySelector('.atlas-widget-bar')!;
const card = (): Element => document.querySelector('.atlas-widget')!;
const idle = (): void => { act(() => { vi.advanceTimersByTime(4000); }); };

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

/** A hand's way onto the card: across its edge, then on to where the pointer rests. */
function arriveAt(x: number, y: number): void {
  fireEvent.mouseEnter(card(), { clientX: 980, clientY: y });
  for (const at of [960, 940, 920, x]) fireEvent.mouseMove(card(), { clientX: at, clientY: y });
}

describe('the widget bar under a pointer', () => {
  it('stays passive while the pointer rests, though the card it collapses to slides out from under it', () => {
    renderBar();
    arriveAt(900, 20);
    idle();
    expect(bar().classList).toContain('passive');

    // The browser's answer to the card shrinking under the pointer: a leave where the pointer already was
    fireEvent.mouseLeave(card(), { clientX: 900, clientY: 20 });
    expect(bar().classList).toContain('passive');
  });

  it('goes passive four seconds after the pointer last moved over it', () => {
    renderBar();
    arriveAt(900, 20);
    act(() => { vi.advanceTimersByTime(3000); });
    fireEvent.mouseMove(card(), { clientX: 905, clientY: 20 });
    act(() => { vi.advanceTimersByTime(3000); });
    expect(bar().classList).toContain('active');

    idle();
    expect(bar().classList).toContain('passive');
  });

  it('wakes once a resting pointer moves over it again', () => {
    renderBar();
    arriveAt(900, 20);
    idle();

    fireEvent.mouseMove(card(), { clientX: 898, clientY: 21 });
    expect(bar().classList).toContain('active');
  });

  it('wakes once the pointer moves onto it again', () => {
    renderBar();
    arriveAt(900, 20);
    idle();
    fireEvent.mouseLeave(card(), { clientX: 900, clientY: 20 });

    fireEvent.mouseEnter(card(), { clientX: 880, clientY: 22 });
    expect(bar().classList).toContain('active');
  });

  it('stays passive when the pointer moves off it', () => {
    renderBar();
    arriveAt(900, 20);
    idle();

    fireEvent.mouseLeave(card(), { clientX: 900, clientY: 60 });
    expect(bar().classList).toContain('passive');
  });
});
