// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EXPERIMENTAL_FEATURES, EXPERIMENTAL_SWITCHES, experimentalFeatureOn } from '../../src/app/experimental/experimentalFeatures';
import { ExperimentalFeaturesPanel } from '../../src/app/react/components/command-palette/ExperimentalFeaturesPanel';
import { AtlasUIContext } from '../../src/app/react/root/AtlasUIContext';
import { SettingsService } from '../../src/app/services/SettingsService';
import { experimentalSettingsSection } from '../../src/app/settings/experimentalSettingsSection';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { App, Setting, type ToggleComponent } from 'obsidian';
import { memoryPluginData } from '../mocks/pluginData';

const files = new WeakMap<SettingsService, ReturnType<typeof memoryPluginData>>();

/** Settings whose plugin data holds `stored`, read. */
async function settingsFrom(stored: unknown): Promise<SettingsService> {
  const data = memoryPluginData(stored);
  const settings = new SettingsService(new App(), undefined, data);
  files.set(settings, data);
  await settings.initialize();
  return settings;
}

/** The switches as the settings save them to the plugin's data. */
async function savedSwitches(settings: SettingsService): Promise<unknown> {
  await settings.saveSettingsNow();
  return (files.get(settings)?.stored() as { experimental?: unknown } | null)?.experimental;
}

// A switched feature schedules a save; the tests end before it runs.
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('experimental features in the settings', () => {
  it('are all off until the GM switches them on', async () => {
    const settings = await settingsFrom({});
    for (const { id } of EXPERIMENTAL_SWITCHES) expect(settings.get('experimental')[id] === true).toBe(false);
  });

  it('are off in a vault whose settings cannot be reached', () => {
    expect(experimentalFeatureOn(undefined, 'roomBucket')).toBe(false);
    expect(experimentalFeatureOn(createInMemoryApp({ files: {} }).app, 'roomBucket')).toBe(false);
  });

  it('are on where the file says so, and off for anything else it holds', async () => {
    expect((await settingsFrom({ experimental: { roomBucket: true } })).get('experimental').roomBucket === true).toBe(true);
    for (const experimental of [null, 'all', [], { roomBucket: 'yes' }, { roomBucket: 1 }]) {
      expect((await settingsFrom({ experimental })).get('experimental').roomBucket === true).toBe(false);
    }
  });

  it('read the switch of a feature that is no longer experimental as nothing, and keep it in the file', async () => {
    const settings = await settingsFrom({ experimental: { dynamicLighting: true, statblockEditor: true, onlinePlay: true, roomBucket: true } });
    for (const graduated of ['statblockEditor', 'onlinePlay']) {
      expect(EXPERIMENTAL_SWITCHES.map(({ id }): string => id)).not.toContain(graduated);
      expect(EXPERIMENTAL_FEATURES.map(({ id }) => id)).toContain(graduated);
    }
    expect(settings.get('experimental').roomBucket === true).toBe(true);
    expect(await savedSwitches(settings)).toEqual({ dynamicLighting: true, statblockEditor: true, onlinePlay: true, roomBucket: true });
  });

  it('tell their listeners when one is switched, and only then', async () => {
    const settings = await settingsFrom({});
    const heard = vi.fn();
    settings.onChange(heard);
    settings.set('experimental', { roomBucket: false });
    expect(heard).not.toHaveBeenCalled();
    settings.set('experimental', { roomBucket: true });
    expect(heard).toHaveBeenCalledOnce();
    expect(settings.get('experimental').roomBucket === true).toBe(true);
    expect(await savedSwitches(settings)).toEqual({ roomBucket: true });
  });
});

describe('the command palette\'s Experimental features page', () => {
  it('switches a feature on and off, and has no switch for dynamic lighting or online play', async () => {
    const { app } = createInMemoryApp({ files: {} });
    const settings = new SettingsService(app);
    await settings.initialize();
    render(
      <AtlasUIContext.Provider value={{ app, view: null, pixiApp: null, renderer: null }}>
        <ExperimentalFeaturesPanel />
      </AtlasUIContext.Provider>,
    );
    expect(screen.queryByRole('switch', { name: 'Dynamic lighting' })).toBeNull();
    expect(screen.queryByRole('switch', { name: 'Online play' })).toBeNull();
    const toggle = screen.getByRole('switch', { name: 'Room bucket' });
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(toggle);
    expect(settings.get('experimental').roomBucket === true).toBe(true);
    expect(screen.getByRole('switch', { name: 'Room bucket' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('switch', { name: 'Room bucket' }));
    expect(settings.get('experimental').roomBucket === true).toBe(false);
  });
});

/** A settings row that keeps the switch it was given. */
class SwitchRow extends Setting {
  toggle: ToggleComponent | undefined;
  override addToggle(callback: (component: ToggleComponent) => void): this {
    return super.addToggle((component) => { this.toggle = component; callback(component); });
  }
}

describe('Atlas\' settings tab', () => {
  it('lists every experimental feature with the palette\'s name and hint', async () => {
    const section = experimentalSettingsSection(await settingsFrom({}));
    expect(section.heading).toBe('Experimental features');
    expect(section.rows.map(({ name, desc }) => [name, desc])).toEqual(EXPERIMENTAL_SWITCHES.map(({ label, hint }) => [label, hint]));
  });

  it('switches the same setting as the palette page, and each follows the other', async () => {
    const { app } = createInMemoryApp({ files: {} });
    const settings = new SettingsService(app);
    await settings.initialize();
    render(
      <AtlasUIContext.Provider value={{ app, view: null, pixiApp: null, renderer: null }}>
        <ExperimentalFeaturesPanel />
      </AtlasUIContext.Provider>,
    );
    const row = experimentalSettingsSection(settings).rows.find(({ name }) => name === 'Room bucket')!;
    const setting = new SwitchRow(document.body.createDiv());
    const stopFollowing = row.render(setting);
    const paletteSwitch = (): string | null => screen.getByRole('switch', { name: 'Room bucket' }).getAttribute('aria-checked');

    act(() => { setting.toggle!.setValue(true); });
    expect(settings.get('experimental').roomBucket === true).toBe(true);
    expect(paletteSwitch()).toBe('true');

    fireEvent.click(screen.getByRole('switch', { name: 'Room bucket' }));
    expect(settings.get('experimental').roomBucket === true).toBe(false);
    expect(setting.toggle!.toggleEl.classList.contains('is-enabled')).toBe(false);

    stopFollowing?.();
    act(() => { settings.set('experimental', { roomBucket: true }); });
    expect(setting.toggle!.toggleEl.classList.contains('is-enabled')).toBe(false);
    document.body.empty();
  });
});
