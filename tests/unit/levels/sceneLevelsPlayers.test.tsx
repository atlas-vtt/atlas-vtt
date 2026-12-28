// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as tokenStore from '../../../src/app/account/tokenStore';
import { setPlayerTokenSource } from '../../../src/app/characters/playerTokens';
import { SceneLevelsPanel } from '../../../src/app/react/components/command-palette/SceneLevelsPanel';
import { AtlasUIContext } from '../../../src/app/react/root/AtlasUIContext';
import { ViewStoreProvider } from '../../../src/app/react/ViewStoreContext';
import { createViewAtlasStore, type ViewAtlasStore } from '../../../src/app/storeFactory';
import type { TokenEntity } from '../../../src/app/types';
import type { SceneLevel } from '../../../src/app/types/sceneLevelTypes';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

afterEach(() => { cleanup(); setPlayerTokenSource(null); vi.restoreAllMocks(); });

const level = (id: string, name: string, more: Partial<SceneLevel> = {}): SceneLevel => ({ id, name, elevation: { bottom: 0, top: 10 }, background: `maps/${id}.png`, ...more });

function open(levels: SceneLevel[], tokens: Record<string, TokenEntity> = {}): ViewAtlasStore {
  vi.spyOn(tokenStore, 'onlinePlayAvailable').mockReturnValue(true);
  const { app } = createInMemoryApp({ files: {} });
  const store = createViewAtlasStore(app, `players-floors-${Math.random()}`);
  store.setState((state) => ({ persistenceEnabled: false, mapPath: 'scenes/inn.atlasmap', mapLoaded: true, background: levels[0]!.background, levels, objects: { ...state.objects, tokens } }));
  render(<AtlasUIContext.Provider value={{ app, view: null, pixiApp: null, renderer: null }}><ViewStoreProvider store={store}><SceneLevelsPanel /></ViewStoreProvider></AtlasUIContext.Provider>);
  return store;
}
const press = (name: string): void => { act(() => { fireEvent.click(screen.getByRole('button', { name })); }); };

describe('what Scene Levels says of the players\' Map screen', () => {
  it('is what they can open: a level the party stands on, one only a pin leads to, and one the GM shut', () => {
    const hero = { id: 'hero', kind: 'character', name: 'Hero', x: 1, y: 1, side: 'players', level: 'taproom' } as unknown as TokenEntity;
    open([level('cellar', 'Cellar'), level('taproom', 'Taproom'), level('attic', 'Attic', { onPlayersMap: false })], { hero });
    expect(screen.getByRole('button', { name: 'Players open Cellar only through a pin' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('button', { name: 'Players can open Taproom on their Map' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: "Players can't open Attic" }).getAttribute('aria-pressed')).toBe('false');
  });

  it('follows whose a token is, which changes without the scene', () => {
    const wolf = { id: 'wolf', kind: 'character', name: 'Wolf', x: 1, y: 1, level: 'taproom' } as unknown as TokenEntity;
    open([level('cellar', 'Cellar'), level('taproom', 'Taproom')], { wolf });
    expect(screen.getByRole('button', { name: 'Players open Taproom only through a pin' })).toBeTruthy();
    act(() => setPlayerTokenSource({ isPlayers: ({ id }) => id === 'wolf', subscribe: () => () => undefined }));
    expect(screen.getByRole('button', { name: 'Players can open Taproom on their Map' })).toBeTruthy();
  });

  it('changes with a press: a level only a pin leads to is opened to them, then shut', () => {
    const store = open([level('cellar', 'Cellar'), level('taproom', 'Taproom')]);
    press('Players open Cellar only through a pin');
    expect(store.getState().levels?.[0]?.onPlayersMap).toBe(true);
    press('Players can open Cellar on their Map');
    expect(store.getState().levels?.[0]?.onPlayersMap).toBe(false);
    expect(screen.getByRole('button', { name: "Players can't open Cellar" })).toBeTruthy();
  });
});
