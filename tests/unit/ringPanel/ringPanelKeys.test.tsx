// @vitest-environment jsdom
import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { openEditTokenModal } from '../../../src/app/pixi/token-renderer/EditTokenModal';
import { openMapRingPanel } from '../../../src/app/ringPanel/MapRingPanel';
import { canRunMapHotkeys } from '../../../src/app/keyboard/mapHotkeys';
import { createViewAtlasStore, type ViewAtlasStore } from '../../../src/app/storeFactory';
import type { Token } from '../../../src/app/types';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

afterEach(() => {
  const cancel = screen.queryByRole('button', { name: 'Cancel' });
  if (cancel) act(() => { cancel.click(); });
  act(() => { fireEvent.pointerDown(document.body); });
  document.body.replaceChildren();
});

function placed(): { app: ReturnType<typeof createInMemoryApp>['app']; store: ViewAtlasStore; own: () => Token } {
  const { app } = createInMemoryApp({ files: { 'tokens/t.png': 'T' } });
  const store = createViewAtlasStore(app, `ring-panel-keys-${Math.random()}`);
  const token: Token = { id: 't', kind: 'token', imagePath: 'tokens/t.png', x: 0, y: 0, look: { ring: 'atlas:oak' } };
  store.setState({ persistenceEnabled: false, objects: { ...store.getState().objects, tokens: { t: token } } });
  return { app, store, own: () => store.getState().objects.tokens.t as Token };
}

const rings = (): HTMLElement => screen.getByRole('radiogroup', { name: 'Rings' });

describe('keys pressed in the ring panel of Edit token belong to the panel', () => {
  function editToken(): () => Token {
    const { app, store, own } = placed();
    act(() => { openEditTokenModal(own(), store, app, []); });
    act(() => { fireEvent.click(screen.getByRole('button', { name: 'Ring: Oak' })); });
    act(() => { fireEvent.click(within(rings()).getByRole('radio', { name: 'Walnut' })); });
    return own;
  }

  it('Enter in its search neither saves nor closes the dialog', () => {
    const own = editToken();
    fireEvent.keyDown(screen.getByRole('searchbox', { name: 'Search rings' }), { key: 'Enter' });
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
    expect(own().look).toEqual({ ring: 'atlas:oak' });
  });

  it('Enter in a ring\'s menu neither saves nor closes the dialog', () => {
    const own = editToken();
    act(() => { fireEvent.contextMenu(within(rings()).getByRole('radio', { name: 'Iron' })); });
    fireEvent.keyDown(screen.getAllByRole('menuitem')[0]!, { key: 'Enter' });
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
    expect(own().look).toEqual({ ring: 'atlas:oak' });
  });

  it('Enter in the dialog itself still saves it', () => {
    const own = editToken();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    fireEvent.keyDown(within(document.querySelector<HTMLElement>('.atlas-edit-token-modal')!).getAllByRole('textbox')[0]!, { key: 'Enter' });
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(own().look).toEqual({ ring: 'atlas:wood' });
  });
});

it('runs no map shortcut (Delete among them) while the map\'s ring panel is open', () => {
  const { app, store } = placed();
  // The map's view is the active leaf, so its shortcuts run where nothing else takes the key.
  const leaf = document.body.createDiv({ cls: 'workspace-leaf mod-active' });
  leaf.createDiv({ cls: 'atlas-react-ui-container' });
  const press = (target: Element): KeyboardEvent => {
    const event = new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true });
    target.dispatchEvent(event);
    return event;
  };
  act(() => { openMapRingPanel(app, store, ['t'], { x: 10, y: 10 }); });
  expect(canRunMapHotkeys(press(within(rings()).getByRole('radio', { name: 'Iron' })))).toBe(false);
  act(() => { fireEvent.pointerDown(document.body); });
  expect(canRunMapHotkeys(press(leaf))).toBe(true);
});
