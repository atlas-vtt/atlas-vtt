// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openEditTokenModal } from '../../../src/app/pixi/token-renderer/EditTokenModal';
import { isHeld } from '../../../src/app/ringPanel/heldPictures';
import { createViewAtlasStore, type ViewAtlasStore } from '../../../src/app/storeFactory';
import type { Token } from '../../../src/app/types';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

// A background from the computer is converted in the image workers, which a test has not: each test says how that goes.
const convert = vi.hoisted(() => vi.fn());
vi.mock('../../../src/app/imageProcessing/imageProcessing', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../../src/app/imageProcessing/imageProcessing')>(),
  optimizeImage: convert,
}));
const notices = vi.hoisted(() => vi.fn());
vi.mock('../../../src/app/ui/notice', () => ({ showNotice: notices }));

let addresses = 0;
beforeEach(() => {
  convert.mockReset();
  notices.mockReset();
  URL.createObjectURL = vi.fn(() => `blob:picture-${++addresses}`);
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => {
  const cancel = screen.queryByRole('button', { name: 'Cancel' });
  if (cancel) act(() => { cancel.click(); });
  document.body.replaceChildren();
});

function open(): { store: ViewAtlasStore; saved: () => Token; files: Map<string, unknown> } {
  const { app, files } = createInMemoryApp({ files: { 'tokens/goblin.png': 'G' } });
  const store = createViewAtlasStore(app, `edit-token-pictures-${Math.random()}`);
  const token: Token = { id: 't', kind: 'character', name: 'Goblin', imagePath: 'tokens/goblin.png', x: 0, y: 0 } as Token;
  store.setState({ persistenceEnabled: false, objects: { ...store.getState().objects, tokens: { t: token } } });
  act(() => { openEditTokenModal(token, store, app, []); });
  return { store, saved: () => store.getState().objects.tokens.t as Token, files };
}

/** Renames the token and gives it a background picture from the computer in its ring panel; returns the picture's address. */
function renameAndPickBackground(): string {
  fireEvent.change(screen.getByDisplayValue('Goblin'), { target: { value: 'Boss Goblin' } });
  act(() => { fireEvent.click(screen.getByRole('button', { name: 'Ring: Iron' })); });
  const panel = within(document.querySelector<HTMLElement>('.atlas-ring-panel')!);
  act(() => { fireEvent.click(panel.getByRole('button', { name: 'Picture…' })); });
  act(() => { fireEvent.click(screen.getByRole('menuitem', { name: 'From the computer…' })); });
  const input = document.querySelector<HTMLInputElement>('input.atlas-hidden-file-input')!;
  act(() => { fireEvent.change(input, { target: { files: [new File(['bg'], 'bg.png', { type: 'image/png' })] } }); });
  return `blob:picture-${addresses}`;
}

const save = (): Promise<void> => act(async () => { screen.getByRole('button', { name: 'Save' }).click(); });

describe('Edit token with a background picture from the computer', () => {
  it('keeps the dialog open with everything typed, says so, and stores nothing where the picture cannot be stored', async () => {
    const { saved, files } = open();
    renameAndPickBackground();
    convert.mockRejectedValue(new Error('no workers'));
    const before = [...files.keys()];
    await save();
    await waitFor(() => expect(notices).toHaveBeenCalledWith('Could not store the token\'s pictures. Nothing was saved.'));
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
    expect(screen.getByDisplayValue('Boss Goblin')).toBeTruthy();
    expect(saved()).toMatchObject({ name: 'Goblin' });
    expect([...files.keys()]).toEqual(before);
  });

  it('saves the name and the stored picture together once the picture is stored', async () => {
    const { saved, files } = open();
    renameAndPickBackground();
    convert.mockResolvedValue({ image: new Blob([new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])]) });
    await save();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save' })).toBeNull());
    const picture = (saved().look?.background as { picture: string }).picture;
    expect(saved()).toMatchObject({ name: 'Boss Goblin' });
    expect(files.has(picture)).toBe(true);
  });

  it('holds the picture while the dialog is open and lets it go when it closes unsaved', () => {
    open();
    const address = renameAndPickBackground();
    expect(isHeld(address)).toBe(true);
    act(() => { screen.getByRole('button', { name: 'Cancel' }).click(); });
    expect(isHeld(address)).toBe(false);
  });
});
