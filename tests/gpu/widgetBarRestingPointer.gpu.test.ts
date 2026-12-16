import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import css from '../../styles/main.scss?inline';
import { DASHBOARD_THEME } from './dashboardTheme';
import { mouse } from './realMouse';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { createViewAtlasStore } from '../../src/app/storeFactory';
import { AtlasUIContext } from '../../src/app/react/root/AtlasUIContext';
import { ResponsiveWidgetBar } from '../../src/app/react/components/ResponsiveWidgetBar';
import type { CounterWidget } from '../../src/app/types/widgetTypes';

/**
 * The bar collapses its cards four seconds after its last use. A card that shrinks out from under
 * a resting mouse makes the browser send a leave with the mouse where it was; that is no use, so
 * the bar stays passive instead of waking and collapsing again. Real stylesheet, real mouse, moved as a
 * hand moves it: across the bar's edge and on to where it rests.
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

  const sleep = (ms: number): Promise<void> => new Promise((resolve) => { window.setTimeout(resolve, ms); });
  let pointer = { x: 500, y: 300 };

  /** A step a frame, twenty of them, from where the mouse is to `to`. */
  async function glide(to: { x: number; y: number }): Promise<void> {
    const from = pointer;
    for (let step = 1; step <= 20; step++) {
      await mouse.hover(from.x + ((to.x - from.x) * step) / 20, from.y + ((to.y - from.y) * step) / 20);
      await sleep(16);
    }
    pointer = to;
  }

  async function showBar(): Promise<Element> {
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
    pointer = { x: 500, y: 300 };
    await mouse.hover(pointer.x, pointer.y);
    return document.querySelector('.atlas-widget-bar')!;
  }

  /** The bar's states, each change once, over `ms`. */
  async function statesOver(bar: Element, ms: number, meanwhile?: () => Promise<void>): Promise<string[]> {
    const states: string[] = [];
    const observer = new MutationObserver(() => {
      const state = bar.classList.contains('passive') ? 'passive' : 'active';
      if (states.at(-1) !== state) states.push(state);
    });
    observer.observe(bar, { attributes: true, attributeFilter: ['class'] });
    await meanwhile?.();
    await sleep(ms);
    observer.disconnect();
    return states;
  }

  /** On the label's left end, which the passive card no longer covers. */
  const restingPlace = (): { x: number; y: number } => {
    const label = document.querySelector('.atlas-widget-label-text')!.getBoundingClientRect();
    return { x: label.left + 2, y: label.top + 4 };
  };

  it('goes passive once and stays so while the mouse rests on the card', async () => {
    const bar = await showBar();
    await glide(restingPlace());

    expect(await statesOver(bar, 5500)).toEqual(['passive']);
  });

  it('stays passive when the mouse leaves it', async () => {
    const bar = await showBar();
    // On the card's right end, which the passive card still covers
    const card = document.querySelector('.atlas-widget')!.getBoundingClientRect();
    await glide({ x: card.right - 6, y: card.top + card.height / 2 });
    await sleep(4500);
    expect(bar.classList).toContain('passive');
    expect(bar.matches(':hover')).toBe(true);

    expect(await statesOver(bar, 500, () => mouse.hover(500, 300))).toEqual([]);
    expect(bar.matches(':hover')).toBe(false);
  });
});
