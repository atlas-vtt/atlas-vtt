// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { createViewAtlasStore, type ViewAtlasStore } from '../../src/app/storeFactory';
import { AtlasUIContext } from '../../src/app/react/root/AtlasUIContext';
import { ResponsiveWidgetBar } from '../../src/app/react/components/ResponsiveWidgetBar';
import { readCounterValue } from '../../src/app/utils/counterWidget';
import type { CounterWidget } from '../../src/app/types/widgetTypes';

const fear: CounterWidget = {
  id: 'fear', type: 'counter', label: 'Fear', icon: 'skull',
  visible: true, visibleToPlayers: true, value: 5, min: 0, max: 12, order: 0,
};

interface Bar { store: ViewAtlasStore; root: HTMLElement }

function openBar(): Bar {
  const { app } = createInMemoryApp();
  const store = createViewAtlasStore(app, 'map');
  store.getState().setPersistenceEnabled(false);
  store.getState().addWidget(fear);
  const root = document.body.createDiv();
  render(
    <AtlasUIContext.Provider value={{ app, view: null, pixiApp: null, renderer: null }}>
      <ResponsiveWidgetBar store={store} viewId="map" />
    </AtlasUIContext.Provider>,
    { container: root },
  );
  return { store, root };
}

const counterValue = (bar: Bar): number => readCounterValue(bar.store.getState(), fear);
const shown = (bar: Bar): string | null | undefined => bar.root.querySelector('.atlas-widget-counter .atlas-widget-value')?.textContent;

function type(bar: Bar, input: string, key = 'Enter'): void {
  act(() => { (bar.root.querySelector('.atlas-widget-counter .atlas-widget-value') as HTMLElement).click(); });
  const field = bar.root.querySelector('.atlas-widget-value-input') as HTMLInputElement;
  act(() => {
    field.value = input;
    field.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  });
}

afterEach(() => { cleanup(); document.body.empty(); });

describe('counter widget typed value', () => {
  it('sets a typed number and changes the value by a signed amount', () => {
    const bar = openBar();
    const steps = [
      { input: '+3', expected: 8 },
      { input: '-2', expected: 6 },
      { input: '-9/2', expected: 2 },
      { input: '7', expected: 7 },
      { input: '+2+1', expected: 10 },
    ];
    for (const { input, expected } of steps) {
      type(bar, input);
      expect(counterValue(bar)).toBe(expected);
      expect(shown(bar)).toBe(String(expected));
    }
  });

  it('clamps the result to the counter range', () => {
    const bar = openBar();
    type(bar, '+20');
    expect(counterValue(bar)).toBe(12);
    type(bar, '-50');
    expect(counterValue(bar)).toBe(0);
    type(bar, '40');
    expect(counterValue(bar)).toBe(12);
  });

  it('keeps the value on input it cannot read or on Escape', () => {
    const bar = openBar();
    for (const input of ['abc', '+1d6', '']) {
      type(bar, input);
      expect(counterValue(bar)).toBe(5);
    }
    type(bar, '+3', 'Escape');
    expect(counterValue(bar)).toBe(5);
  });
});
