// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openEditTokenModal } from '../../../src/app/pixi/token-renderer/EditTokenModal';
import { isHeld } from '../../../src/app/ringPanel/heldPictures';
import { createViewAtlasStore } from '../../../src/app/storeFactory';
import type { Token } from '../../../src/app/types';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

// The image workers a test has not: art reads as see-through, a held vellum is stored as it is, and each stored vellum
// is painted only when the test lets it finish (a quick one at once).
const work = vi.hoisted(() => ({ render: vi.fn(), paints: [] as Array<() => void> }));
vi.mock('../../../src/app/imageProcessing/imageProcessing', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../../src/app/imageProcessing/imageProcessing')>(),
  renderVellumImage: work.render,
  readArtSurface: async (still: Blob) => ({ surface: 'see-through', copy: still, masks: { size: { width: 1, height: 1 }, alpha: { width: 1, height: 1, alpha: new Uint8Array([0]) }, cut: null } }),
  optimizeImage: async (file: Blob) => ({ image: file }),
}));

const ART = 'tokens/wisp.png';
const STORED = 'atlas-vtt/assets/look-Wisp_vellum_1_a.webp';

let addresses: string[] = [];
beforeEach(() => {
  addresses = [];
  URL.createObjectURL = vi.fn(() => { addresses.push(`blob:vellum-${addresses.length}`); return addresses[addresses.length - 1]!; });
  URL.revokeObjectURL = vi.fn();
  work.paints.length = 0;
  work.render.mockReset();
  work.render.mockImplementation((_art: Blob, options: { maxSize: number }) => new Promise((resolve) => {
    const paint = (): void => resolve({ image: new Blob([new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])], { type: 'image/webp' }), thumbnail: null, preview: null, sourcePreview: null, clear: 0.3 });
    if (options.maxSize < 1024) paint();
    else work.paints.push(paint);
  }));
});
afterEach(() => {
  const cancel = screen.queryByRole('button', { name: 'Cancel' });
  if (cancel) act(() => { cancel.click(); });
  document.body.replaceChildren();
});

function open(fields: Partial<Token> = {}): { saved: () => Token; files: Map<string, unknown> } {
  const { app, files } = createInMemoryApp({ files: { [ART]: 'W', [STORED]: 'OLD VELLUM' } });
  const store = createViewAtlasStore(app, `edit-token-vellum-${Math.random()}`);
  const token = { id: 't', kind: 'character', name: 'Wisp', imagePath: ART, x: 0, y: 0, ...fields } as Token;
  store.setState({ persistenceEnabled: false, objects: { ...store.getState().objects, tokens: { t: token } } });
  act(() => { openEditTokenModal(token, store, app, []); });
  return { saved: () => store.getState().objects.tokens.t as Token, files };
}

const panel = (): ReturnType<typeof within> => within(document.querySelector<HTMLElement>('.atlas-ring-panel')!);
const openPanel = (): void => act(() => { fireEvent.click(screen.getByRole('button', { name: /^Ring: / })); });
const chooseRing = (name: string): void => act(() => { fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Rings' })).getByRole('radio', { name })); });
const press = async (name: string): Promise<void> => {
  const button = await waitFor(() => {
    const found = panel().getByRole('button', { name }) as HTMLButtonElement;
    expect(found.disabled).toBe(false);
    return found;
  });
  act(() => { fireEvent.click(button); });
};
const save = (): Promise<void> => act(async () => { screen.getByRole('button', { name: 'Save' }).click(); });
const cancel = (): void => act(() => { screen.getByRole('button', { name: 'Cancel' }).click(); });
/** Lets the `index`th stored vellum finish. */
async function finish(index: number): Promise<void> {
  await waitFor(() => expect(work.paints[index]).toBeDefined());
  await act(async () => {
    work.paints[index]!();
    for (let turn = 0; turn < 10; turn += 1) await new Promise((resolve) => setTimeout(resolve, 0));
  });
}
const ringless = { look: { ring: null }, showRing: false } as const;
const vellumOf = (token: Token): { picture: string; vellum: unknown; auto?: boolean } => token.look?.background as never;

describe('vellum in Edit token on a map', () => {
  it('a colour picked after a ring was put on: both are saved with the ring\'s vellum', async () => {
    const { saved, files } = open(ringless);
    openPanel();
    chooseRing('Iron');
    await press('Red');
    await finish(0);
    await save();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save' })).toBeNull(), { timeout: 5000 });
    expect(saved()).toMatchObject({ ringColor: expect.any(String), look: { ring: 'atlas:iron', background: { vellum: true, auto: true } } });
    expect(files.has(vellumOf(saved()).picture)).toBe(true);
    expect(work.paints).toHaveLength(1);
  });

  it('saved before the ring\'s vellum is made: the save waits for it and stores it', async () => {
    const { saved } = open(ringless);
    openPanel();
    chooseRing('Iron');
    await save();
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
    await finish(0);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save' })).toBeNull(), { timeout: 5000 });
    expect(saved().look).toMatchObject({ ring: 'atlas:iron', background: { vellum: true, auto: true } });
  });

  it('cancelled while its save waits for the vellum: nothing is saved', async () => {
    const { saved } = open(ringless);
    openPanel();
    chooseRing('Iron');
    await waitFor(() => expect(work.paints).toHaveLength(1));
    await save();
    cancel();
    await act(async () => { work.paints[0]!(); for (let turn = 0; turn < 10; turn += 1) await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(saved().look).toEqual({ ring: null });
    expect(addresses.filter(isHeld)).toEqual([]);
  });

  it('cancelled before the ring\'s vellum is made: nothing is saved, nothing is held', async () => {
    const { saved } = open(ringless);
    openPanel();
    chooseRing('Iron');
    await waitFor(() => expect(work.paints).toHaveLength(1));
    cancel();
    await act(async () => { work.paints[0]!(); await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(saved().look).toEqual({ ring: null });
    expect(addresses.filter(isHeld)).toEqual([]);
  });

  it.each([['None', null], ['Sage vellum', { vellum: '#93a07c' }]] as const)('%s after a vellum: that one is saved, and the first is never held', async (second, expected) => {
    const { saved } = open({ look: { ring: 'atlas:iron' } });
    openPanel();
    await press('Plum vellum');
    await press(second);
    for (let index = 0; index < work.paints.length || index < 1; index += 1) await finish(index);
    await save();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save' })).toBeNull(), { timeout: 5000 });
    if (expected === null) expect(saved().look?.background).toBeNull();
    else expect(saved().look?.background).toMatchObject(expected);
    expect(addresses.filter(isHeld)).toEqual([]);
  });

  it('a token that has vellum: opened and saved, it keeps its vellum as it is; cancelled, nothing changes', async () => {
    const own = { look: { ring: 'atlas:iron', background: { picture: STORED, vellum: true, auto: true } } } as const;
    const first = open(own);
    const before = first.saved().look;
    await save();
    expect(first.saved().look).toBe(before);
    document.body.replaceChildren();
    const second = open(own);
    openPanel();
    await press('Sage vellum');
    await waitFor(() => expect(work.paints).toHaveLength(1));
    cancel();
    await act(async () => { work.paints[0]!(); for (let turn = 0; turn < 10; turn += 1) await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(second.saved().look).toEqual(own.look);
    expect(addresses.filter(isHeld)).toEqual([]);
  });

  it('a token that has vellum, given another vellum: the new one is saved and stored', async () => {
    const { saved, files } = open({ look: { ring: 'atlas:iron', background: { picture: STORED, vellum: true, auto: true } } });
    openPanel();
    await press('Sage vellum');
    await finish(0);
    await save();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save' })).toBeNull(), { timeout: 5000 });
    expect(saved().look?.background).toMatchObject({ vellum: '#93a07c' });
    expect(vellumOf(saved()).picture).not.toBe(STORED);
    expect(files.has(vellumOf(saved()).picture)).toBe(true);
  });
});
