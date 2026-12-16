import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import css from '../../styles/main.scss?inline';
import { DASHBOARD_THEME } from './dashboardTheme';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { createViewAtlasStore } from '../../src/app/storeFactory';
import { AtlasUIContext } from '../../src/app/react/root/AtlasUIContext';
import { ResponsiveWidgetBar } from '../../src/app/react/components/ResponsiveWidgetBar';
import type { CounterWidget } from '../../src/app/types/widgetTypes';

/**
 * The bar collapses its cards four seconds after its last use. A card that shrinks out from under
 * a resting mouse makes the browser send a leave with the mouse where it was; that is no use, so
 * the bar stays passive instead of waking and collapsing again. Real stylesheet, real mouse.
 */

const fear: CounterWidget = {
  id: 'fear', type: 'counter', label: 'Fear of the dark below', icon: 'skull', visible: true, visibleToPlayers: true, value: 3, order: 0,
};

describe('the widget bar under a resting mouse', () => {
  const style = document.createElement('style');
  style.textContent = DASHBOARD_THEME + css;
  let root: Root | null = null;

  beforeEach(async () => {
    await page.viewport(1000, 600);
    document.head.append(style);
  });

  afterEach(() => {
    root?.unmount();
    root = null;
    document.body.replaceChildren();
    style.remove();
  });

  it('goes passive once and stays so while the mouse rests on the card', async () => {
    const { app } = createInMemoryApp();
    const store = createViewAtlasStore(app, 'map');
    store.getState().setPersistenceEnabled(false);
    store.setState({ widgetSettings: { ...store.getState().widgetSettings, widgets: { fear } } });
    const host = document.body.appendChild(document.createElement('div'));
    host.className = 'atlas-vtt-plugin';
    root = createRoot(host);
    root.render(createElement(AtlasUIContext.Provider, { value: { app, view: null, pixiApp: null, renderer: null } },
      createElement(ResponsiveWidgetBar, { store, viewId: 'map' })));
    await expect.poll(() => document.querySelector('.atlas-widget-label-text')).toBeTruthy();

    // On the label's left end, which the passive card no longer covers
    await userEvent.hover(page.getByText(fear.label), { position: { x: 2, y: 4 } });
    const bar = document.querySelector('.atlas-widget-bar')!;
    const states: string[] = [];
    const observer = new MutationObserver(() => {
      const state = bar.classList.contains('passive') ? 'passive' : 'active';
      if (states.at(-1) !== state) states.push(state);
    });
    observer.observe(bar, { attributes: true, attributeFilter: ['class'] });
    await new Promise((resolve) => { window.setTimeout(resolve, 5500); });
    observer.disconnect();

    expect(states).toEqual(['passive']);
  });
});
