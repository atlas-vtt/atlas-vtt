// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { requestUrl } from 'obsidian';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MUSIC_COLLECTIONS, type MusicCollection } from '../../../src/app/soundLibrary/musicPacks';
import { DownloadManager } from '../../../src/app/downloads/DownloadManager';
import { libraryRig, type LibraryRig } from '../../helpers/libraryRig';

vi.mock('obsidian', async (original) => ({ ...(await original<typeof import('obsidian')>()), requestUrl: vi.fn() }));
vi.mock('../../../src/app/ui/notice', () => ({ showNotice: vi.fn(() => ({ setMessage: vi.fn(), hide: vi.fn() })) }));

let rig: LibraryRig;
let host: HTMLElement;
const offer = (): HTMLButtonElement | null => [...host.querySelectorAll<HTMLButtonElement>('.atlas-sound-lib__starter')].find((button) => button.textContent?.includes('Get starter music')) ?? null;

function collection(id: MusicCollection['id']): MusicCollection {
  const found = MUSIC_COLLECTIONS.find((each) => each.id === id);
  if (!found) throw new Error(`no ${id}`);
  return found;
}
const VINDSVEPT = collection('vindsvept');

/** Opens the offer and the composer's submenu, and returns that submenu. */
async function openComposer(composer: MusicCollection): Promise<HTMLElement> {
  await act(async () => offer()?.click());
  await act(async () => fireEvent.keyDown(screen.getByRole('menuitem', { name: composer.credit.name }), { key: 'ArrowRight' }));
  const menu = screen.getAllByRole('menu').find((each) => within(each).queryByRole('menuitem', { name: /^The (complete|rest of the) collection/ }));
  if (!menu) throw new Error(`no menu of ${composer.credit.name}`);
  return menu;
}

function addPacks(packs: readonly { name: string; tracks: number }[], folder: string): string[] {
  const paths = packs.flatMap((pack) => Array.from({ length: pack.tracks }, (_, i) => `${folder}/${pack.name}/Instrumental/Track ${i}.opus`));
  for (const path of paths) rig.locations.music.addFile(path);
  return paths;
}

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  rig = await libraryRig({ local: { music: '/m', ambience: '/a' } });
  rig.locations.music.addFile('Theme.ogg');
  host = document.body.createDiv({ cls: 'workspace-leaf mod-active' });
});

afterEach(() => {
  rig.unmount();
  host.remove();
  vi.mocked(requestUrl).mockReset();
});

describe('the music pack offer', () => {
  it('stands under the music root and offers one submenu per composer', async () => {
    await act(async () => rig.mount(host));
    await waitFor(() => expect(offer()).not.toBeNull());
    expect(offer()?.closest('[aria-label="Music"]')).not.toBeNull();
    await act(async () => offer()?.click());
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Vindsvept', 'Scott Buckley']);
  });

  it.each([
    ['vindsvept', '28 hours of free fantasy music365 tracks · 1.2 GB'],
    ['scott-buckley', '18 hours of free fantasy and sci-fi music234 tracks · 779 MB'],
  ] as const)('lists every pack of %s with its size, all of them first', async (id, whole) => {
    const composer = collection(id);
    await act(async () => rig.mount(host));
    await waitFor(() => expect(offer()).not.toBeNull());
    const items = within(await openComposer(composer)).getAllByRole('menuitem').map((item) => item.textContent ?? '');
    // The whole collection leads, with how long it plays, from the catalogue's seconds.
    expect(items[0]).toBe(`The complete collection${whole}`);
    // A pack not yet there is a plain row, not a checkbox: choosing it downloads it.
    expect(items.slice(1).map((item) => item.replace(/[\d,]+ tracks? · [\d,]+ MB$/, ''))).toEqual(composer.packs.map((pack) => pack.name));
    expect(screen.queryAllByRole('menuitemcheckbox')).toEqual([]);
  });

  it('marks a pack that lies in its composer\'s folder already, and leaves only once every composer\'s packs do', async () => {
    const [first] = VINDSVEPT.packs;
    if (!first) throw new Error('no packs');
    const firstPaths = addPacks([first], VINDSVEPT.folder);
    await act(async () => rig.mount(host));
    await act(async () => { await rig.library.settle('music', firstPaths); });
    await waitFor(() => expect(offer()).not.toBeNull());
    const menu = await openComposer(VINDSVEPT);
    expect(within(menu).getByRole('menuitemcheckbox', { name: new RegExp(first.name) }).getAttribute('aria-checked')).toBe('true');

    const vindsvept = addPacks(VINDSVEPT.packs, VINDSVEPT.folder);
    await act(async () => { await rig.library.settle('music', vindsvept); });
    // One composer whole is not all: the offer stays for the other.
    expect(offer()).not.toBeNull();
    const others = MUSIC_COLLECTIONS.filter((each) => each !== VINDSVEPT).flatMap((each) => addPacks(each.packs, each.folder));
    await act(async () => { await rig.library.settle('music', others); });
    await waitFor(() => expect(offer()).toBeNull());
  });

  it('shows a pack on its way or partly there instead of starting it twice, and the rest of the collection queues one job per missing pack', async () => {
    const [first, second] = VINDSVEPT.packs;
    if (!first || !second) throw new Error('no packs');
    // Never answered: every job stays on its way.
    vi.mocked(requestUrl).mockImplementation(() => new Promise(() => undefined) as ReturnType<typeof requestUrl>);
    const paths = Array.from({ length: 3 }, (_, i) => `${VINDSVEPT.folder}/${second.name}/Instrumental/Track ${i}.opus`);
    for (const file of paths) rig.locations.music.addFile(file);
    await act(async () => rig.mount(host));
    await act(async () => { await rig.library.settle('music', paths); });
    await waitFor(() => expect(offer()).not.toBeNull());
    let menu = await openComposer(VINDSVEPT);
    expect(within(menu).getByRole('menuitem', { name: new RegExp(second.name) }).textContent).toContain(`Get the rest · 3 of ${second.tracks}`);
    await act(async () => within(menu).getByRole('menuitem', { name: new RegExp(`^${first.name}`) }).click());
    const manager = DownloadManager.forApp(rig.app);
    expect(manager.job(`music-pack:vindsvept:${first.id}`)?.state).toBe('downloading');

    menu = await openComposer(VINDSVEPT);
    const row = within(menu).getByRole('menuitem', { name: new RegExp(`^${first.name}`) });
    expect(row.getAttribute('aria-disabled') ?? row.getAttribute('data-disabled')).not.toBeNull();
    expect(row.textContent).toContain('0%');
    await act(async () => within(menu).getByRole('menuitem', { name: /^The rest of the collection/ }).click());
    expect(manager.jobs().map((job) => job.id)).toEqual(VINDSVEPT.packs.map((pack) => `music-pack:vindsvept:${pack.id}`));
    expect(manager.jobs().slice(1).every((job) => job.state === 'queued')).toBe(true);
  });
});
