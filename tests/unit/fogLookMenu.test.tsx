// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MotionGlobalConfig } from 'framer-motion';
import { Modal, type TFile } from 'obsidian';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/app/ui/notice', () => ({ showNotice: vi.fn() }));

import { FogToolBar } from '../../src/app/packages/components/toolbar/FogToolBar';
import { AtlasUIContext, type AtlasUIContextValue } from '../../src/app/react/root/AtlasUIContext';
import { ViewStoreProvider } from '../../src/app/react/ViewStoreContext';
import { createViewAtlasStore, type ViewAtlasStore } from '../../src/app/storeFactory';
import { PLAIN_FOG_LOOK } from '../../src/app/fog/fogLook';
import { showNotice } from '../../src/app/ui/notice';
import { createInMemoryApp } from '../mocks/inMemoryVault';

beforeAll(() => { MotionGlobalConfig.skipAnimations = true; });
afterAll(() => { MotionGlobalConfig.skipAnimations = false; });
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.mocked(showNotice).mockClear();
});

const RITUAL = 'art/ritual circle.png';

/** The picker the menu opens, as the GM would answer it: with the file at `path`. */
interface Picker { getItems(): TFile[]; onChooseItem(file: TFile): void }

function renderBar(files: Record<string, string> = { [RITUAL]: 'png', 'notes/Crypt.md': '# Crypt' }): { store: ViewAtlasStore; pickers: Picker[] } {
  const { app } = createInMemoryApp({ files });
  const store = createViewAtlasStore(app, `fog-look-bar-${Math.random()}`);
  store.getState().setPersistenceEnabled(false);
  store.setState({ activeTool: 'fog', isMapLoading: false });
  const pickers: Picker[] = [];
  vi.spyOn(Modal.prototype, 'open').mockImplementation(function (this: Modal) { pickers.push(this as unknown as Picker); });
  const ui = { app, view: null, pixiApp: null, renderer: { getMapRect: () => null, getFogCoverage: () => null } } as unknown as AtlasUIContextValue;
  render(<AtlasUIContext.Provider value={ui}><ViewStoreProvider store={store}><FogToolBar /></ViewStoreProvider></AtlasUIContext.Provider>);
  return { store, pickers };
}

const openMore = (): void => { fireEvent.click(screen.getByRole('button', { name: 'More' })); };
const choose = (name: string): void => { fireEvent.click(screen.getByRole('radio', { name })); };
const disabled = (element: HTMLElement): boolean => element.hasAttribute('disabled') || element.getAttribute('aria-disabled') === 'true';

describe('the fog look in the fog tool\'s More menu', () => {
  it('starts plain, its picture\'s rows in place and disabled', () => {
    renderBar();
    openMore();
    expect(screen.getByRole('radio', { name: 'Plain' }).getAttribute('aria-checked')).toBe('true');
    expect(disabled(screen.getByRole('button', { name: 'Choose picture' }))).toBe(true);
    expect(disabled(screen.getByRole('radio', { name: 'Tile' }))).toBe(true);
    expect(screen.getByRole('slider', { name: 'Tile size' }).closest('.atlas-dropdown-slider-row--disabled')).not.toBeNull();
  });

  it('picks a picture of the vault, lists images only, and stretches it over the map', () => {
    const { store, pickers } = renderBar();
    openMore();
    choose('Picture');
    expect(pickers).toHaveLength(1);
    expect(pickers[0]!.getItems().map((file) => file.path)).toEqual([RITUAL]);
    act(() => { pickers[0]!.onChooseItem(pickers[0]!.getItems()[0]!); });
    expect(store.getState().fogLook).toEqual({ kind: 'picture', path: RITUAL, fit: { mode: 'stretch' } });
  });

  it('tiles the picture at the size the slider sets, and keeps it through Plain and back', () => {
    const { store } = renderBar();
    act(() => { store.getState().setFogLook({ kind: 'picture', path: RITUAL, fit: { mode: 'stretch' } }); });
    openMore();
    expect(screen.getByRole('button', { name: 'ritual circle.png' })).toBeTruthy();
    choose('Tile');
    expect(store.getState().fogLook).toEqual({ kind: 'picture', path: RITUAL, fit: { mode: 'tile', scale: 1 } });
    const slider = screen.getByRole('slider', { name: 'Tile size' });
    act(() => { slider.focus(); });
    fireEvent.keyDown(slider, { key: 'ArrowRight' });
    expect(store.getState().fogLook).toEqual({ kind: 'picture', path: RITUAL, fit: { mode: 'tile', scale: 1.1 } });
    choose('Plain');
    expect(store.getState().fogLook).toEqual(PLAIN_FOG_LOOK);
    choose('Picture');
    expect(store.getState().fogLook).toEqual({ kind: 'picture', path: RITUAL, fit: { mode: 'tile', scale: 1.1 } });
  });

  it('says so where the vault has no image, and stays plain', () => {
    const { store, pickers } = renderBar({ 'notes/Crypt.md': '# Crypt' });
    openMore();
    choose('Picture');
    expect(pickers).toHaveLength(0);
    expect(showNotice).toHaveBeenCalledWith('The vault has no images');
    expect(store.getState().fogLook).toEqual(PLAIN_FOG_LOOK);
  });
});
