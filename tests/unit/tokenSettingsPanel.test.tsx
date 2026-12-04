// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AMMO, HP, STRESS } from '../mocks/resourceFixtures';

const definitions = vi.hoisted(() => ({ list: [] as unknown[] }));
vi.mock('../../src/app/services/AssetService', () => ({ AssetService: { getInstance: () => ({ initialize: () => new Promise<void>(() => undefined) }) } }));
vi.mock('../../src/app/resources/collectionResources', () => ({ mapResources: () => definitions.list }));

import { TokenSettingsPanel } from '../../src/app/react/components/command-palette/TokenSettingsPanel';
import { createInMemoryApp } from '../mocks/inMemoryVault';

function view(hiddenResources: string[], nameplateSize?: number) {
  const state = {
    mapPath: 'maps/cave.atlasmap',
    tokenSettings: { showNameplates: false, hiddenResources, showInstanceBadges: true, tokenRingSize: 1, ...(nameplateSize !== undefined && { nameplateSize }) },
    setTokenSettings: vi.fn(),
  };
  return { state, view: { app: createInMemoryApp().app, atlasStore: { getState: () => state, subscribe: () => () => undefined } } as never };
}
const isOn = (name: string): boolean => screen.getByRole('switch', { name }).getAttribute('aria-checked') === 'true';

afterEach(cleanup);

const NAMEPLATE_SIZE_STEPS = [
  { description: 'shows the normal nameplate size for a scene that never set one and raises it a step', stored: undefined, key: 'ArrowRight', expectedShown: '8', expectedSaved: 9 },
  { description: 'lowers a scene\'s nameplate size a step', stored: 12, key: 'ArrowLeft', expectedShown: '12', expectedSaved: 11 },
] as const;

describe('scene token settings', () => {
  it('offers the two bar switches a map always had, each showing what the map hides', () => {
    definitions.list = [HP, STRESS];
    const { view: atlasView } = view(['stress']);
    render(<TokenSettingsPanel view={atlasView} />);
    expect(isOn('Show HP bars')).toBe(true);
    expect(isOn('Show Stress bars')).toBe(false);
  });

  it('hides and shows one resource without touching the others', () => {
    definitions.list = [HP, STRESS, AMMO];
    const { view: atlasView, state } = view(['stress']);
    render(<TokenSettingsPanel view={atlasView} />);
    fireEvent.click(screen.getByRole('switch', { name: 'Show HP bars' }));
    expect(state.setTokenSettings).toHaveBeenLastCalledWith(expect.objectContaining({ hiddenResources: ['stress', 'hp'] }));
    fireEvent.click(screen.getByRole('switch', { name: 'Show Stress bars' }));
    expect(state.setTokenSettings).toHaveBeenLastCalledWith(expect.objectContaining({ hiddenResources: [] }));
    // The third resource of a collection is a wheel
    expect(screen.getByRole('switch', { name: 'Show Ammo wheels' })).toBeTruthy();
  });

  it('names a resource by the socket it is in, not by its place in the list', () => {
    definitions.list = [{ ...AMMO, slot: 4 }, { ...HP, slot: 1 }];
    render(<TokenSettingsPanel view={view([]).view} />);
    expect(screen.getByRole('switch', { name: 'Show HP bars' })).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Show Ammo wheels' })).toBeTruthy();
  });

  it.each(NAMEPLATE_SIZE_STEPS)('$description', ({ stored, key, expectedShown, expectedSaved }) => {
    definitions.list = [HP];
    const { view: atlasView, state } = view([], stored);
    render(<TokenSettingsPanel view={atlasView} />);
    const slider = screen.getByRole('slider', { name: 'Nameplate size' });
    expect(screen.getByText(expectedShown)).toBeTruthy();
    fireEvent.keyDown(slider, { key });
    expect(state.setTokenSettings).toHaveBeenLastCalledWith(expect.objectContaining({ nameplateSize: expectedSaved }));
  });

  it('does not lower the nameplate size below the smallest', () => {
    definitions.list = [HP];
    const { view: atlasView, state } = view([], 6);
    render(<TokenSettingsPanel view={atlasView} />);
    fireEvent.keyDown(screen.getByRole('slider', { name: 'Nameplate size' }), { key: 'ArrowLeft' });
    expect(state.setTokenSettings).not.toHaveBeenCalled();
  });
});
