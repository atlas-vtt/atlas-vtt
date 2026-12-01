// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { SceneWeatherSection, windText } from '../../src/app/packages/components/toolbar/SceneWeatherSection';
import { WEATHER_START } from '../../src/app/lighting/sceneWeather';
import { ViewStoreProvider } from '../../src/app/react/ViewStoreContext';
import { createViewAtlasStore, type ViewAtlasStore } from '../../src/app/storeFactory';
import { createInMemoryApp } from '../mocks/inMemoryVault';

afterEach(cleanup);

function renderSection(): ViewAtlasStore {
  const store = createViewAtlasStore(createInMemoryApp().app, `weather-section-${Math.random()}`);
  store.getState().setPersistenceEnabled(false);
  render(<ViewStoreProvider store={store}><SceneWeatherSection /></ViewStoreProvider>);
  return store;
}

const sliders = (): HTMLElement[] => screen.getAllByRole('slider');

describe('the weather in the lighting menu', () => {
  it('gives a scene weather of the kind chosen, and takes it away with Clear', () => {
    const store = renderSection();
    expect(screen.getByRole('radio', { name: 'Clear' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('radio', { name: 'Snow' }));
    expect(store.getState().weather).toEqual({ kind: 'snow', ...WEATHER_START });
    fireEvent.click(screen.getByRole('radio', { name: 'Embers' }));
    expect(store.getState().weather?.kind).toBe('embers');
    fireEvent.click(screen.getByRole('radio', { name: 'Clear' }));
    expect(store.getState().weather).toBeNull();
  });

  it('keeps the wind and density when the kind changes', () => {
    const store = renderSection();
    act(() => { store.getState().setSceneWeather({ kind: 'rain', direction: 200, speed: 0.9, density: 0.2 }); });
    fireEvent.click(screen.getByRole('radio', { name: 'Sandstorm' }));
    expect(store.getState().weather).toEqual({ kind: 'sand', direction: 200, speed: 0.9, density: 0.2 });
  });

  it('sets the wind and the density as each slider moves, and holds them still without weather', () => {
    const store = renderSection();
    for (const slider of sliders()) expect(slider.getAttribute('data-disabled')).not.toBeNull();
    act(() => { store.getState().setSceneWeather({ kind: 'mist', direction: 90, speed: 0.5, density: 0.5 }); });
    const [direction, speed, density] = sliders();
    fireEvent.keyDown(direction!, { key: 'ArrowRight' });
    expect(store.getState().weather?.direction).toBe(95);
    fireEvent.keyDown(speed!, { key: 'ArrowLeft' });
    expect(store.getState().weather?.speed).toBeCloseTo(0.49);
    fireEvent.keyDown(density!, { key: 'End' });
    expect(store.getState().weather?.density).toBe(1);
  });

  it('shows the wind as degrees and the way it blows', () => {
    expect(windText(0)).toBe('0° ↑');
    expect(windText(135)).toBe('135° ↘');
    expect(windText(350)).toBe('350° ↑');
  });
});
