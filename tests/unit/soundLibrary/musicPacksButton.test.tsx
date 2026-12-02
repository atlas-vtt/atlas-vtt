// @vitest-environment jsdom
import { act, screen, waitFor, within } from '@testing-library/react';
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
const BUCKLEY = collection('scott-buckley');
const jobsOf = (composer: MusicCollection): string[] => composer.packs.map((pack) => `music-pack:${composer.id}:${pack.id}`);

function addPacks(packs: readonly { name: string; tracks: number }[], folder: string, tracks?: number, size?: number): string[] {
  const paths = packs.flatMap((pack) => Array.from({ length: tracks ?? pack.tracks }, (_, i) => `${folder}/${pack.name}/Instrumental/Track ${i}.opus`));
  for (const path of paths) rig.locations.music.addFile(path, size);
  return paths;
}

async function mountWith(paths: string[] = []): Promise<void> {
  await act(async () => rig.mount(host));
  if (paths.length > 0) await act(async () => { await rig.library.settle('music', paths); });
}

async function openPanel(): Promise<HTMLElement> {
  await waitFor(() => expect(offer()).not.toBeNull());
  await act(async () => offer()?.click());
  return screen.getByRole('dialog', { name: 'Get starter music' });
}

const whole = (panel: HTMLElement): HTMLButtonElement => within(panel).getByRole('button', { name: /^The (complete|rest of the) collection/ });
const section = (panel: HTMLElement, composer: MusicCollection): HTMLElement => within(panel).getByRole('region', { name: composer.credit.name });
const toggle = (panel: HTMLElement, composer: MusicCollection): HTMLButtonElement => within(section(panel, composer)).getByRole('button', { name: new RegExp(`^${composer.credit.name}`) });
const packNames = (panel: HTMLElement, composer: MusicCollection): string[] => within(section(panel, composer)).queryAllByRole('listitem').map((item) => within(item).getByRole('button').querySelector('.atlas-sound-packs__label')?.textContent ?? '');
const packRow = (panel: HTMLElement, composer: MusicCollection, name: string): HTMLButtonElement => within(section(panel, composer)).getByRole('button', { name: new RegExp(`^${name}`) });

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  // Never answered: every job stays on its way.
  vi.mocked(requestUrl).mockImplementation(() => new Promise(() => undefined) as ReturnType<typeof requestUrl>);
  rig = await libraryRig({ local: { music: '/m', ambience: '/a' } });
  rig.locations.music.addFile('Theme.ogg');
  host = document.body.createDiv({ cls: 'workspace-leaf mod-active' });
});

afterEach(() => {
  rig.unmount();
  host.remove();
  vi.mocked(requestUrl).mockReset();
});

describe('the music pack panel', () => {
  it('opens from the offer under the music root with every composer whole on top, then each composer\'s section folded out', async () => {
    await mountWith();
    expect(offer()?.closest('[aria-label="Music"]')).not.toBeNull();
    const panel = await openPanel();
    // Both composers together, with how long they play, from the catalogue's seconds.
    expect(whole(panel).textContent).toBe('The complete collection46 hours of free fantasy and sci-fi music599 tracks · 2 GB');
    expect(within(panel).getAllByRole('region').map((each) => each.getAttribute('aria-label'))).toEqual(['Vindsvept', 'Scott Buckley']);
    expect(toggle(panel, VINDSVEPT).textContent).toBe('Vindsvept28 hours of free fantasy music');
    expect(toggle(panel, BUCKLEY).textContent).toBe('Scott Buckley18 hours of free fantasy and sci-fi music');
    expect(within(section(panel, VINDSVEPT)).getByRole('button', { name: 'Get all of Vindsvept' }).textContent).toBe('365 tracks · 1.2 GB');
    expect(within(section(panel, BUCKLEY)).getByRole('button', { name: 'Get all of Scott Buckley' }).textContent).toBe('234 tracks · 779 MB');
    expect(packNames(panel, VINDSVEPT)).toEqual(VINDSVEPT.packs.map((pack) => pack.name));
    expect(packNames(panel, BUCKLEY)).toEqual(BUCKLEY.packs.map((pack) => pack.name));
  });

  it('folds a composer\'s packs away and back, leaving the other composer\'s', async () => {
    await mountWith();
    const panel = await openPanel();
    await act(async () => toggle(panel, VINDSVEPT).click());
    expect(toggle(panel, VINDSVEPT).getAttribute('aria-expanded')).toBe('false');
    expect(packNames(panel, VINDSVEPT)).toEqual([]);
    expect(packNames(panel, BUCKLEY)).toHaveLength(BUCKLEY.packs.length);
    await act(async () => toggle(panel, VINDSVEPT).click());
    expect(packNames(panel, VINDSVEPT)).toHaveLength(VINDSVEPT.packs.length);
  });

  it('fetches every missing or partial pack of both composers from the top row, and leaves the packs that are there', async () => {
    const [first, second] = VINDSVEPT.packs;
    if (!first || !second) throw new Error('no packs');
    await mountWith([...addPacks([first], VINDSVEPT.folder), ...addPacks([second], VINDSVEPT.folder, 3)]);
    const panel = await openPanel();
    expect(whole(panel).textContent).toMatch(/^The rest of the collection/);
    expect(packRow(panel, VINDSVEPT, second.name).textContent).toContain(`Get the rest · 3 of ${second.tracks}`);
    await act(async () => whole(panel).click());
    const manager = DownloadManager.forApp(rig.app);
    expect(manager.jobs().map((job) => job.id)).toEqual([...jobsOf(VINDSVEPT).slice(1), ...jobsOf(BUCKLEY)]);
    // All of it on its way: nothing is left for the top row to start.
    expect(whole(panel).disabled).toBe(true);
    expect(packRow(panel, VINDSVEPT, second.name).disabled).toBe(true);
    expect(packRow(panel, VINDSVEPT, second.name).textContent).toContain('0%');
    expect(packRow(panel, BUCKLEY, BUCKLEY.packs[0]?.name ?? '').textContent).toContain('Queued');
  });

  it('counts only the tracks a partly downloaded pack lacks, and their bytes, in what the rest would fetch', async () => {
    const [partial, ...others] = BUCKLEY.packs;
    if (!partial) throw new Error('no packs');
    // Stopped at 7 of its 10 tracks: 14 MB of its 23.7 MB lie there.
    await mountWith([...addPacks(VINDSVEPT.packs, VINDSVEPT.folder), ...addPacks(others, BUCKLEY.folder), ...addPacks([partial], BUCKLEY.folder, 7, 2_000_000)]);
    const panel = await openPanel();
    expect(whole(panel).textContent).toBe('The rest of the collection13 min of free fantasy and sci-fi music3 tracks · 10 MB');
    expect(within(section(panel, BUCKLEY)).getByRole('button', { name: 'Get the rest of Scott Buckley' }).textContent).toBe('3 tracks · 10 MB');
  });

  it('fetches only its own composer\'s packs from a section', async () => {
    await mountWith();
    const panel = await openPanel();
    await act(async () => within(section(panel, BUCKLEY)).getByRole('button', { name: 'Get all of Scott Buckley' }).click());
    expect(DownloadManager.forApp(rig.app).jobs().map((job) => job.id)).toEqual(jobsOf(BUCKLEY));
    // All of it on its way: the get says so, and keeps its press rather than letting it through to fold the head.
    const coming = within(section(panel, BUCKLEY)).getByRole('button', { name: 'All of Scott Buckley is on its way' });
    expect(coming.disabled).toBe(true);
    expect(coming.classList.contains('atlas-sound-packs__get--there')).toBe(false);
    expect(within(section(panel, VINDSVEPT)).getByRole('button', { name: 'Get all of Vindsvept' }).disabled).toBe(false);
  });

  it('fetches one pack from its row', async () => {
    const [first] = BUCKLEY.packs;
    if (!first) throw new Error('no packs');
    await mountWith();
    const panel = await openPanel();
    packRow(panel, BUCKLEY, first.name).focus();
    await act(async () => packRow(panel, BUCKLEY, first.name).click());
    expect(DownloadManager.forApp(rig.app).jobs().map((job) => job.id)).toEqual([`music-pack:scott-buckley:${first.id}`]);
    // The row is disabled now; the panel holds the focus, so Tab and the keys stay in it.
    expect(packRow(panel, BUCKLEY, first.name).disabled).toBe(true);
    expect(document.activeElement).toBe(panel);
    expect(within(section(panel, BUCKLEY)).getByRole('button', { name: 'Get the rest of Scott Buckley' })).not.toBeNull();
  });

  it('ticks a composer whose packs are all there, offers the rest of the collection, and leaves only once every composer\'s packs are there', async () => {
    await mountWith(addPacks(VINDSVEPT.packs, VINDSVEPT.folder));
    const panel = await openPanel();
    const done = within(section(panel, VINDSVEPT)).getByRole('button', { name: 'All of Vindsvept is downloaded' });
    expect(done.disabled).toBe(true);
    expect(done.classList.contains('atlas-sound-packs__get--there')).toBe(true);
    for (const pack of VINDSVEPT.packs) {
      expect(packRow(panel, VINDSVEPT, pack.name).disabled).toBe(true);
      expect(within(packRow(panel, VINDSVEPT, pack.name)).getByRole('img', { name: 'Downloaded' })).not.toBeNull();
    }
    expect(within(section(panel, BUCKLEY)).queryAllByRole('img', { name: 'Downloaded' })).toEqual([]);
    expect(whole(panel).textContent).toBe('The rest of the collection18 hours of free fantasy and sci-fi music234 tracks · 779 MB');

    await act(async () => { await rig.library.settle('music', addPacks(BUCKLEY.packs, BUCKLEY.folder)); });
    await waitFor(() => expect(offer()).toBeNull());
  });

  it('stays open while its offer leaves, ticked once every pack is there, and never opens again by itself', async () => {
    await mountWith();
    const panel = await openPanel();
    expect(offer()?.getAttribute('aria-expanded')).toBe('true');
    const paths = [...addPacks(VINDSVEPT.packs, VINDSVEPT.folder), ...addPacks(BUCKLEY.packs, BUCKLEY.folder)];
    await act(async () => { await rig.library.settle('music', paths); });
    await waitFor(() => expect(offer()).toBeNull());
    expect(screen.getByRole('dialog', { name: 'Get starter music' })).toBe(panel);
    expect(within(whole(panel)).getByRole('img', { name: 'Downloaded' })).not.toBeNull();

    // Escape goes back to the music root, as the offer that opened the panel has left.
    await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement?.closest('.atlas-sound-lib__root')?.closest('[aria-label="Music"]')).not.toBeNull();

    await act(async () => {
      await rig.locations.music.trash(paths[0] ?? '');
      await rig.library.reread('music');
    });
    await waitFor(() => expect(offer()).not.toBeNull());
    expect(offer()?.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('stays open, focus kept, while linking the music folder turns the first steps into the rail', async () => {
    rig.unmount();
    rig = await libraryRig();
    await mountWith();
    expect(host.querySelector('.atlas-sound-lib__nolink')).not.toBeNull();
    const panel = await openPanel();
    await waitFor(() => expect(panel.contains(document.activeElement)).toBe(true));
    await act(async () => { await rig.roots.linkChosen('music', '/m'); });
    await waitFor(() => expect(host.querySelector('.atlas-sound-lib__nolink')).toBeNull());
    expect(host.querySelector('[aria-label="Music"] .atlas-sound-lib__root')).not.toBeNull();
    expect(screen.getByRole('dialog', { name: 'Get starter music' })).toBe(panel);
    expect(panel.contains(document.activeElement)).toBe(true);
  });

  it('opens from the music root\'s ⋯ menu, where the whole collection is ticked once every pack is there', async () => {
    await mountWith([...addPacks(VINDSVEPT.packs, VINDSVEPT.folder), ...addPacks(BUCKLEY.packs, BUCKLEY.folder)]);
    const music = host.querySelector<HTMLElement>('[aria-label="Music"]');
    if (!music) throw new Error('no music root');
    await act(async () => within(music).getByRole('button', { name: 'Options of Music' }).click());
    await act(async () => screen.getByRole('menuitem', { name: /Get starter music/ }).click());
    const panel = screen.getByRole('dialog', { name: 'Get starter music' });
    expect(whole(panel).textContent).toBe('The complete collection46 hours of free fantasy and sci-fi music599 tracks · 2 GB');
    expect(within(whole(panel)).getByRole('img', { name: 'Downloaded' })).not.toBeNull();
    expect(whole(panel).disabled).toBe(true);
    expect(within(section(panel, BUCKLEY)).getByRole('button', { name: 'All of Scott Buckley is downloaded' }).disabled).toBe(true);
  });
});
