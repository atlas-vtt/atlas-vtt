import '../setup/obsidianDom';
import '../../styles/main.scss';
import React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import type { App } from 'obsidian';
import { ModuleOffer } from '../../src/app/packages/components/asset-manager/components/ModuleOffer';
import { OPTIONAL_MODULES } from '../../src/app/modules/optionalModules';
import { AtlasUIContext } from '../../src/app/react/root/AtlasUIContext';
import { SettingsService } from '../../src/app/services/SettingsService';
import { createInMemoryApp } from '../mocks/inMemoryVault';

/** The Obsidian variables the empty state's sizes come from, at their default values. */
const OBSIDIAN = `
  body { margin: 0; --input-height: 30px; --font-ui-small: 13px; --font-ui-smaller: 12px; --font-medium: 500; --font-normal: 400;
    --radius-s: 4px; --radius-m: 8px; --radius-l: 12px; --font-interface: sans-serif; background: #1e1e1e; color: #dadada;
    --background-secondary: #262626; --interactive-accent: #8a5cf5; --background-primary: #1e1e1e; --background-modifier-border: #363636; --background-modifier-hover: #2a2a2a; --interactive-normal: #2a2a2a; --interactive-accent-hover: #9d75f7; --text-on-accent: #fff; --font-ui-medium: 15px; --text-normal: #dadada; --text-muted: #a3a3a3; --text-faint: #666; --divider-color: #363636; }
  .frame { position: absolute; inset: 0; width: 700px; height: 520px; display: flex; flex-direction: column; }
`;

const BOOKS = OPTIONAL_MODULES.find((module) => module.tab === 'books')!;
const centre = (box: DOMRect): number => (box.left + box.right) / 2;

describe("an optional module's offer in its tab", () => {
  let root: Root | null = null;
  let host: HTMLElement | null = null;
  const style = document.createElement('style');

  afterEach(() => {
    act(() => root?.unmount());
    host?.remove();
    style.remove();
  });

  it('stands centred in the content area: title, one line, and the step beside a quiet Hide, both pressable', async () => {
    await page.viewport(900, 600);
    style.textContent = OBSIDIAN;
    document.head.append(style);
    const { app } = createInMemoryApp();
    await new SettingsService(app).initialize();
    // Installed and off: the offer turns it on.
    (app as App).plugins = { plugins: {}, enabledPlugins: new Set(), manifests: { [BOOKS.pluginId]: { id: BOOKS.pluginId, name: 'Atlas VTT - Books', version: '1.0.0', minAppVersion: '1.0.0', author: '', description: '' } } };
    host = document.body.createDiv({ cls: 'atlas-vtt-plugin frame theme-dark' });
    root = createRoot(host);
    await act(async () => {
      root?.render(React.createElement(AtlasUIContext.Provider, { value: { app, view: null, pixiApp: null, renderer: null } },
        React.createElement(ModuleOffer, { app, module: BOOKS })));
    });

    const area = document.querySelector<HTMLElement>('.atlas-asset-manager-content')!.getBoundingClientRect();
    const state = document.querySelector<HTMLElement>('.atlas-empty-state')!;
    const title = state.querySelector('h3')!;
    const hint = state.querySelector('p')!;
    const [turnOn, hide] = [...state.querySelectorAll<HTMLButtonElement>('.atlas-module-offer__actions button')];
    expect(title.textContent).toBe('Atlas VTT - Books');
    expect(turnOn?.textContent).toBe('Turn on');
    expect(hide?.textContent).toBe('Hide');

    // Centred both ways in the pane, the hint on at most two lines.
    const box = state.getBoundingClientRect();
    expect(Math.abs(centre(box) - centre(area))).toBeLessThan(1);
    expect(Math.abs((box.top + box.bottom) / 2 - (area.top + area.bottom) / 2)).toBeLessThan(2);
    expect(hint.getBoundingClientRect().height).toBeLessThanOrEqual(3 * parseFloat(getComputedStyle(hint).fontSize));

    // One row, centred under the hint; the step is the filled button, Hide is quiet, and each takes a press.
    const first = turnOn!.getBoundingClientRect();
    const second = hide!.getBoundingClientRect();
    expect(Math.abs(first.top - second.top)).toBeLessThan(1);
    expect(first.top).toBeGreaterThan(hint.getBoundingClientRect().bottom);
    expect(Math.abs((first.left + second.right) / 2 - centre(area))).toBeLessThan(1);
    expect(getComputedStyle(turnOn!).backgroundColor).not.toBe(getComputedStyle(hide!).backgroundColor);
    for (const button of [turnOn!, hide!]) {
      const rect = button.getBoundingClientRect();
      expect(document.elementFromPoint(centre(rect), (rect.top + rect.bottom) / 2)?.closest('button')).toBe(button);
      expect(button.scrollWidth).toBeLessThanOrEqual(button.clientWidth + 1);
    }
    await page.screenshot({ path: '__screenshots__/asset-manager/module-offer.png', element: host });
  });
});
