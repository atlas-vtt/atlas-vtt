// @vitest-environment jsdom
import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { openEditTokenModal } from '../../../src/app/pixi/token-renderer/EditTokenModal';
import { createViewAtlasStore, type ViewAtlasStore } from '../../../src/app/storeFactory';
import type { Token } from '../../../src/app/types';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

afterEach(() => {
  const cancel = screen.queryByRole('button', { name: 'Cancel' });
  if (cancel) act(() => { cancel.click(); });
  document.body.replaceChildren();
});

function open(fields: Partial<Token> = {}): { store: ViewAtlasStore; saved: () => Token } {
  const { app } = createInMemoryApp({ files: { 'tokens/t.png': 'T' } });
  const store = createViewAtlasStore(app, `edit-token-ring-${Math.random()}`);
  const token: Token = { id: 't', kind: 'token', imagePath: 'tokens/t.png', x: 0, y: 0, ...fields };
  store.setState({ persistenceEnabled: false, objects: { ...store.getState().objects, tokens: { t: token } } });
  act(() => { openEditTokenModal(token, store, app, []); });
  return { store, saved: () => store.getState().objects.tokens.t as Token };
}

const save = (): void => act(() => { screen.getByRole('button', { name: 'Save' }).click(); });
const chooseRing = (name: string): void => {
  act(() => { fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Rings' })).getByRole('radio', { name })); });
};

describe('the ring row of a placed token\'s Edit token dialog', () => {
  it('opens the ring panel, and what is chosen there is saved with the dialog', () => {
    const { saved } = open({ look: { ring: 'atlas:oak' } });
    act(() => { fireEvent.click(screen.getByRole('button', { name: 'Ring: Oak' })); });
    chooseRing('Walnut');
    expect(screen.getByRole('button', { name: 'Ring: Walnut' })).toBeTruthy();
    // Nothing is written before Save
    expect(saved().look).toEqual({ ring: 'atlas:oak' });
    // Escape closes the panel and leaves the dialog open
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(screen.queryByRole('radiogroup', { name: 'Rings' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
    save();
    expect(saved()).toMatchObject({ look: { ring: 'atlas:wood' }, showRing: true });
  });

  it('goes back to the library token\'s look, keeping the Ring Color the menu set', () => {
    const { saved } = open({ look: { ring: null, background: { colour: '#222222' } }, showRing: false, ringColor: '#e93147' });
    const back = screen.getByRole('button', { name: 'Library token\'s look' });
    act(() => { back.click(); });
    expect((back as HTMLButtonElement).disabled).toBe(true);
    save();
    expect(saved().look).toBeUndefined();
    expect(saved().showRing).toBeUndefined();
    expect(saved().ringColor).toBe('#e93147');
  });

  it('writes nothing of the ring where the row was left alone', () => {
    const { saved } = open({ look: { ring: 'atlas:oak' }, ringColor: '#086ddd' });
    const before = saved();
    save();
    expect(saved().look).toBe(before.look);
    expect(saved().ringColor).toBe('#086ddd');
  });

  it('shows the token\'s own art in every tile of its panel', () => {
    open({ look: { ring: 'atlas:oak' } });
    act(() => { fireEvent.click(screen.getByRole('button', { name: 'Ring: Oak' })); });
    const tiles = within(screen.getByRole('radiogroup', { name: 'Rings' })).getAllByRole('radio');
    const arts = tiles.map((tile) => tile.querySelector('.atlas-token-image-wrapper img')?.getAttribute('src'));
    expect(arts.length).toBeGreaterThan(1);
    expect(new Set(arts)).toEqual(new Set([expect.stringContaining('tokens/t.png')]));
  });
});
