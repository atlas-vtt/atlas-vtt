// @vitest-environment jsdom
import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { openEditTokenModal } from '../../src/app/pixi/token-renderer/EditTokenModal';
import { createViewAtlasStore } from '../../src/app/storeFactory';
import type { Character } from '../../src/app/types';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { AMMO, ARMOR, HP } from '../mocks/resourceFixtures';
import type { ResourceDefinition } from '../../src/app/resources/resourceTypes';

afterEach(() => document.body.replaceChildren());

const NAMEPLATE_SIZE_CASES = [
  { description: 'saves a nameplate size typed inside the range', typed: '14', expected: 14 },
  { description: 'keeps a nameplate size above the range at the largest', typed: '99', expected: 36 },
  { description: 'keeps a nameplate size below the range at the smallest', typed: '3', expected: 6 },
  { description: 'leaves a token on its scene\'s size while the field stays empty', typed: '', expected: undefined },
] as const;

function open(resources: NonNullable<Character['resources']>, definitions: readonly ResourceDefinition[] = [HP, AMMO]) {
  const { app } = createInMemoryApp({ files: {} });
  const store = createViewAtlasStore(app, `edit-token-${Math.random()}`);
  const token: Character = { id: 't1', kind: 'character', name: 'Gunner', imagePath: 'gunner.png', x: 0, y: 0, resources };
  store.setState({ persistenceEnabled: false, objects: { ...store.getState().objects, tokens: { t1: token } } });
  act(() => openEditTokenModal(token, store, app, definitions));
  /** The number input under the label reading `label`. */
  const input = (label: string): HTMLInputElement =>
    screen.getByText(label).parentElement!.querySelector<HTMLInputElement>('input[type="number"]')!;
  return { app, store, input, saved: (): Character => store.getState().objects.tokens.t1 as Character };
}

describe('Edit token resources', () => {
  it('names a static value plainly: it has no maximum, it is the value', () => {
    const { input } = open({ hp: { current: 5, max: 8 }, armor: { current: 15, max: 15 } }, [HP, ARMOR]);
    expect(input('Armor').value).toBe('15');
    expect(screen.queryByText('Max Armor')).toBeNull();
  });

  it('offers the maximum of every resource the collection defines', () => {
    const { input } = open({ hp: { current: 5, max: 8 } });
    expect(input('Max HP').value).toBe('8');
    expect(input('Max Ammo').value).toBe('');
  });

  it('gives the token a resource it did not have and remembers hand-set maxima', () => {
    const { input, saved } = open({ hp: { current: 5, max: 8 } });
    fireEvent.change(input('Max Ammo'), { target: { value: '6' } });
    fireEvent.change(input('Max HP'), { target: { value: '4' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(saved().resources).toEqual({ hp: { current: 4, max: 4 }, ammo: { current: 6, max: 6 } });
    expect(saved().overriddenMax).toEqual(['hp', 'ammo']);
  });

  it('removes a resource whose maximum was cleared when no statblock supplies one', () => {
    const { input, saved } = open({ hp: { current: 5, max: 8 }, ammo: { current: 2, max: 6 } });
    fireEvent.change(input('Max Ammo'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    // HP has no statblock default either, but its field was left as it was
    expect(saved().resources).toEqual({ hp: { current: 5, max: 8 } });
  });

  it.each(NAMEPLATE_SIZE_CASES)('$description', ({ typed, expected }) => {
    const { input, saved } = open({ hp: { current: 5, max: 8 } });
    fireEvent.change(input('Nameplate size'), { target: { value: typed } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(saved().nameplateSize).toBe(expected);
  });

  it('shows the scene\'s nameplate size where the token has none, and clears its own size back to it', () => {
    const { app, store, input, saved } = open({ hp: { current: 5, max: 8 } });
    store.getState().setTokenSettings({ ...store.getState().tokenSettings, nameplateSize: 12 });
    fireEvent.change(input('Nameplate size'), { target: { value: '20' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(saved().nameplateSize).toBe(20);

    act(() => openEditTokenModal(saved(), store, app, [HP, AMMO]));
    expect(input('Nameplate size').value).toBe('20');
    expect(input('Nameplate size').placeholder).toBe('Scene default: 12');
    fireEvent.click(screen.getByRole('button', { name: 'Use the scene default' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(saved().nameplateSize).toBeUndefined();
  });
});
