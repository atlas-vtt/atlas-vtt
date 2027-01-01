// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SoundPane } from '../../../src/app/react/components/dm-screen/sound/SoundPane';
import { MoodFolderStore } from '../../../src/app/soundLibrary/MoodFolderStore';
import { MoodStore } from '../../../src/app/soundLibrary/MoodStore';
import { pickVaultPicture } from '../../../src/app/ui/vaultPicturePicker';
import { libraryRig, type LibraryRig } from '../../helpers/libraryRig';

vi.mock('../../../src/app/ui/notice', () => ({ showNotice: vi.fn(() => ({ setMessage: vi.fn(), hide: vi.fn() })) }));
vi.mock('../../../src/app/ui/vaultPicturePicker', () => ({ pickVaultPicture: vi.fn() }));

let rig: LibraryRig;
let host: HTMLElement;

const cards = (): HTMLElement[] => [...host.querySelectorAll<HTMLElement>('.atlas-sound-folder-card')];
const cardNames = (): string[] => cards().map((card) => card.querySelector('.atlas-sound-mood__name')?.textContent ?? '');
const cardCounts = (): string[] => cards().map((card) => card.querySelector('.atlas-sound-mood__what')?.textContent ?? '');
const card = (name: string): HTMLElement => cards().find((one) => one.querySelector('.atlas-sound-mood__name')?.textContent === name)!;
const openFolder = (name: string): void => { fireEvent.click(card(name).querySelector<HTMLButtonElement>('.atlas-sound-mood__press')!); };
const tiles = (): string[] => [...host.querySelectorAll<HTMLElement>('.atlas-sound-moods__grid .atlas-sound-mood:not(.atlas-sound-folder-card) .atlas-sound-mood__name')].map((name) => name.textContent ?? '');
const tileKeys = (): (string | null)[] => [...host.querySelectorAll<HTMLElement>('.atlas-sound-moods__grid .atlas-sound-mood:not(.atlas-sound-folder-card) .atlas-sound-mood__press')].map((press) => press.getAttribute('aria-keyshortcuts'));
const back = (): HTMLButtonElement => host.querySelector<HTMLButtonElement>('.atlas-sound-moods__back')!;
const openName = (): string | null => host.querySelector('.atlas-sound-moods__open-name')?.textContent ?? null;
const search = (): HTMLInputElement => host.querySelector<HTMLInputElement>('.atlas-sound-lib input[type="search"]')!;
const type = (text: string): void => { fireEvent.change(search(), { target: { value: text } }); };

beforeEach(async () => {
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 600 });
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 1000 });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  rig = await libraryRig({ local: { music: '/m', ambience: '/a' } });
  const moods = MoodStore.forApp(rig.app);
  moods.createMood({ name: 'Loose', fadeSeconds: 2, music: 'none', layers: [] });
  moods.createMood({ name: 'Goblin Ambush', fadeSeconds: 2, music: 'none', layers: [], folder: 'Battle' });
  moods.createMood({ name: 'Skirmish', fadeSeconds: 2, music: 'none', layers: [], folder: 'Battle' });
  moods.createMood({ name: 'Tavern Night', fadeSeconds: 2, music: 'none', layers: [], folder: 'Tavern' });
  host = document.body.createDiv({ cls: 'workspace-leaf mod-active' });
  await act(async () => rig.mount(host, <SoundPane active />));
  await waitFor(() => expect(search()).toBeTruthy());
});

afterEach(() => {
  rig.unmount();
  cleanup();
  host.remove();
  for (const modal of document.body.querySelectorAll('.modal-container')) modal.remove();
  Reflect.deleteProperty(HTMLElement.prototype, 'clientHeight');
  Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth');
  vi.restoreAllMocks();
});

describe('mood folders as a shelf of tiles', () => {
  it('shows only the folder tiles first, each with its count', async () => {
    await waitFor(() => expect(cards()).toHaveLength(3));
    expect(cardNames()).toEqual(['Battle', 'Tavern', 'No folder']);
    expect(cardCounts()).toEqual(['Moods: 2', 'Moods: 1', 'Moods: 1']);
    expect(tiles()).toEqual([]);
  });

  it('opens one folder at a time, numbers its moods from 1, and goes back to the folders', async () => {
    await waitFor(() => expect(cards()).toHaveLength(3));
    openFolder('Battle');
    await waitFor(() => expect(tiles()).toEqual(['Goblin Ambush', 'Skirmish']));
    expect(openName()).toBe('Battle');
    expect(tileKeys()).toEqual(['1', '2']);
    fireEvent.click(back());
    await waitFor(() => expect(cardNames()).toEqual(['Battle', 'Tavern', 'No folder']));

    openFolder('Tavern');
    await waitFor(() => expect(tiles()).toEqual(['Tavern Night']));
    expect(tileKeys()).toEqual(['1']);
    fireEvent.click(back());

    openFolder('No folder');
    await waitFor(() => expect(tiles()).toEqual(['Loose']));
    expect(tileKeys()).toEqual(['1']);
  });

  it('numbers the tenth mood of a folder 0', async () => {
    await waitFor(() => expect(cards()).toHaveLength(3));
    const moods = MoodStore.forApp(rig.app);
    act(() => {
      for (let n = 1; n <= 8; n++) moods.createMood({ name: `Extra ${n}`, fadeSeconds: 2, music: 'none', layers: [], folder: 'Battle' });
    });
    await waitFor(() => expect(card('Battle').querySelector('.atlas-sound-mood__what')?.textContent).toBe('Moods: 10'));
    openFolder('Battle');
    await waitFor(() => expect(tiles()).toHaveLength(10));
    expect(tileKeys()).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', '0']);
  });

  it('narrows the folder tiles by a folder or mood, and the open folder by its moods', async () => {
    await waitFor(() => expect(cards()).toHaveLength(3));
    type('goblin');
    await waitFor(() => expect(cardNames()).toEqual(['Battle']));
    type('tavern');
    await waitFor(() => expect(cardNames()).toEqual(['Tavern']));
    type('');
    await waitFor(() => expect(cards()).toHaveLength(3));

    openFolder('Battle');
    await waitFor(() => expect(tiles()).toEqual(['Goblin Ambush', 'Skirmish']));
    type('skirmish');
    await waitFor(() => expect(tiles()).toEqual(['Skirmish']));
    expect(tileKeys()).toEqual(['2']);
    type('');
    await waitFor(() => expect(tiles()).toEqual(['Goblin Ambush', 'Skirmish']));
  });

  it('shows the cover saved for a folder', async () => {
    await waitFor(() => expect(cards()).toHaveLength(3));
    MoodFolderStore.forApp(rig.app).saveLook('battle', { cover: 'https://example.test/cover.png', icon: 'castle', tone: 'or' });
    await waitFor(() => expect(card('Battle').querySelector<HTMLImageElement>('.atlas-sound-folder-card__cover')?.src).toBe('https://example.test/cover.png'));
  });

  it('lets the GM customize a folder picture in the folder view', async () => {
    await waitFor(() => expect(cards()).toHaveLength(3));
    openFolder('Battle');
    await waitFor(() => expect(tiles()).toEqual(['Goblin Ambush', 'Skirmish']));
    fireEvent.click(host.querySelector<HTMLButtonElement>('.atlas-sound-moods__folder-edit')!);
    const input = await waitFor(() => {
      const found = document.body.querySelector<HTMLInputElement>('.atlas-sound-popover input[aria-label="Picture"]');
      expect(found).toBeTruthy();
      return found!;
    });
    fireEvent.change(input, { target: { value: '  https://example.test/folder.png  ' } });
    const save = [...document.body.querySelectorAll<HTMLButtonElement>('.atlas-sound-popover button')].find((button) => button.textContent === 'Save')!;
    fireEvent.click(save);
    await waitFor(() => expect(MoodFolderStore.forApp(rig.app).lookOf('battle')).toEqual({ cover: 'https://example.test/folder.png' }));
    fireEvent.click(back());
    await waitFor(() => expect(card('Battle').querySelector<HTMLImageElement>('.atlas-sound-folder-card__cover')?.src).toBe('https://example.test/folder.png'));
  });

  it('applies a picture picked from the vault without closing the editor', async () => {
    await waitFor(() => expect(cards()).toHaveLength(3));
    openFolder('Battle');
    await waitFor(() => expect(tiles()).toEqual(['Goblin Ambush', 'Skirmish']));
    fireEvent.click(host.querySelector<HTMLButtonElement>('.atlas-sound-moods__folder-edit')!);
    const input = await waitFor(() => {
      const found = document.body.querySelector<HTMLInputElement>('.atlas-sound-popover input[aria-label="Picture"]');
      expect(found).toBeTruthy();
      return found!;
    });
    const modal = document.createElement('div');
    modal.className = 'modal-container';
    const choice = document.createElement('button');
    modal.append(choice);
    document.body.append(modal);
    let choose: ((path: string) => void) | null = null;
    vi.mocked(pickVaultPicture).mockImplementation((_app, _texts, onChoose) => { choose = onChoose; });
    const fromVault = [...document.body.querySelectorAll<HTMLButtonElement>('.atlas-sound-popover button')].find((button) => button.textContent?.startsWith('From the vault'))!;
    fireEvent.click(fromVault);
    fireEvent.pointerDown(choice);
    expect(document.body.querySelector('.atlas-sound-popover')).toBeTruthy();
    act(() => { choose?.('https://example.test/from-vault.png'); });
    expect(input.value).toBe('https://example.test/from-vault.png');
    await waitFor(() => expect(document.body.querySelector<HTMLImageElement>('.atlas-sound-folder-edit__preview img')?.src).toBe('https://example.test/from-vault.png'));
  });
});
