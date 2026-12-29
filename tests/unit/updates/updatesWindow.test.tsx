// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import { createAtlasApi } from '../../../src/app/api/atlasApi';
import type { CompanionSignIn } from '../../../src/app/api/apiTypes';
import { companions } from '../../../src/app/updates/companions/CompanionRegistry';
import { ATLAS_ACKNOWLEDGED_KEY, COMPANIONS_ACKNOWLEDGED_KEY, PartRecord } from '../../../src/app/updates/partRecords';
import { UpdatesStore, watchedParts } from '../../../src/app/updates/updatesStore';
import { UpdateWatch } from '../../../src/app/updates/UpdateWatch';
import { FetchedNotes } from '../../../src/app/updates/notes/fetchedNotes';
import type { FetchText } from '../../../src/app/updates/publishedVersion';
import { UpdatesWindow, type UpdatesActions } from '../../../src/app/updates/window/UpdatesWindow';

const BUNDLE = { version: '0.25.0', releases: [
  { version: '0.25.0', date: '2026-12-28', title: 'Rings', markdown: '## New\n\n- **Token rings:** One ring per token.' },
  { version: '0.24.0', date: '2026-12-21', title: 'Books', markdown: '## New\n\n- Books in Atlas.' },
] };

/** Atlas with the given parts installed, what the looks find published, and the window open on them. */
async function openWindow(options: { published?: Record<string, string>; changelog?: FetchText; acknowledged?: Record<string, unknown> } = {}) {
  const manifests: Record<string, unknown> = {};
  const app = { plugins: { manifests } } as unknown as App;
  const api = createAtlasApi(app, () => app, '0.25.0');
  const storage = new Map<string, unknown>(Object.entries(options.acknowledged ?? { [ATLAS_ACKNOWLEDGED_KEY]: '0.25.0' }));
  const acknowledged = new PartRecord({ load: (key) => storage.get(key), save: (key, value) => { storage.set(key, value); } }, ATLAS_ACKNOWLEDGED_KEY, COMPANIONS_ACKNOWLEDGED_KEY);
  const published = options.published ?? {};
  const watch = new UpdateWatch({ parts: () => watchedParts('0.25.0', companions), readPublished: async (part) => published[part.id] ?? null, enabled: () => true, online: () => true, announced: { get: () => '99.0.0', raise: () => undefined }, announce: () => undefined });
  const settings = { get: () => true, onChange: () => () => undefined };
  const store = new UpdatesStore({ installed: '0.25.0', bundle: BUNDLE, companions, watch, acknowledged, settings: settings as never });
  const load = (id: string, name: string, version: string, signIn: Partial<CompanionSignIn> = {}): void => {
    manifests[id] = { id, name, author: 'Rain Maker', version };
    act(() => { api.companions.signIn({ id, repository: `rain/${id}`, needsApi: { major: 0, minor: 4 }, notes: [{ version, markdown: '- Fog banks drift.' }], ...signIn }); });
  };
  const fetch = vi.fn(options.changelog ?? (async () => ({ status: 404, text: 'Not Found' })));
  const actions: { [K in keyof UpdatesActions]: ReturnType<typeof vi.fn> } = {
    checkAgain: vi.fn(() => void watch.check({ force: true })), install: vi.fn(), updateAtlas: vi.fn(), setShowAfterUpdates: vi.fn(), close: vi.fn(),
  };
  /** A look, as the hourly one: it finds what the parts that signed in by now have published. */
  const look = async (): Promise<void> => { await act(async () => { await watch.check(); }); };
  await look();
  const view = (initialId: string | null = null) => render(<UpdatesWindow store={store} fetched={new FetchedNotes(fetch)} actions={actions as unknown as UpdatesActions} initialId={initialId} />);
  return { load, view, fetch, actions, look };
}

afterEach(() => {
  cleanup();
  companions.clear();
});

const sidebar = (): HTMLElement => document.querySelector<HTMLElement>('.atlas-updates__side')!;
const entry = (name: string): HTMLElement => within(sidebar()).getByText(name).closest('button')!;

describe('the updates window', () => {
  it('shows only Atlas without a sidebar, and still offers a waiting update', async () => {
    const { view, actions } = await openWindow({ published: { 'atlas-vtt': '0.26.0' } });
    view();
    expect(document.querySelector('.atlas-updates__side')).toBeNull();
    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('What’s new in Atlas');
    expect(screen.getByText('Version 0.26.0 is ready.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Install with Obsidian' }));
    expect(actions.install).toHaveBeenCalledWith(expect.objectContaining({ id: 'atlas-vtt' }), 1);
    expect(actions.close).toHaveBeenCalledOnce();
  });

  it('groups the parts as the sidebar does, and tells official add-ons from the community\'s', async () => {
    const { view, load, look } = await openWindow({ published: { 'weather-fx': '1.4.0' }, acknowledged: { [ATLAS_ACKNOWLEDGED_KEY]: '0.24.0', [COMPANIONS_ACKNOWLEDGED_KEY]: { 'atlas-books': '0.1.3', 'weather-fx': '1.3.0', fog: '1.0.0' } } });
    load('atlas-books', 'Atlas VTT - Books', '0.1.4');
    load('weather-fx', 'Example Weather', '1.3.0');
    load('fog', 'Fog', '1.0.0', { needsApi: { major: 0, minor: 9 } });
    await look();
    view();
    const groups = [...sidebar().querySelectorAll('.atlas-updates__group')].map((group) => [
      group.querySelector('.atlas-updates__group-heading')!.textContent,
      [...group.querySelectorAll('.atlas-updates__entry-name')].map((name) => name.textContent),
    ]);
    expect(groups).toEqual([['Just updated', ['Atlas VTT', 'Books']], ['Update available', ['Example Weather']], ['Update Atlas first', ['Fog']]]);
    expect(entry('Atlas VTT').getAttribute('aria-current')).toBe('true');
    expect(within(entry('Atlas VTT')).getByText('0.24.0 → 0.25.0')).toBeTruthy();
    expect(screen.getByText('Token rings:')).toBeTruthy();
    expect(screen.queryByText('Books in Atlas.')).toBeNull();

    fireEvent.click(entry('Fog'));
    expect(screen.getByText('Fog needs a newer Atlas.')).toBeTruthy();
    expect(screen.getByText('Needs a newer Atlas · Community add-on by Rain Maker')).toBeTruthy();
    fireEvent.click(entry('Books'));
    expect(screen.getByText('0.1.3 → 0.1.4 · Official add-on')).toBeTruthy();
    const marked = [...sidebar().querySelectorAll('.atlas-updates__entry')].filter((each) => within(each as HTMLElement).queryByRole('img', { name: 'Official add-on' }));
    expect(marked.map((each) => each.querySelector('.atlas-updates__entry-name')!.textContent)).toEqual(['Books']);
  });

  it('reads the notes of a waiting release only once its entry is chosen, and again after a failure', async () => {
    let answer = { status: 0, text: '' };
    const changelog: FetchText = async () => answer;
    const { view, load, fetch, look } = await openWindow({ published: { 'weather-fx': '1.5.0' }, changelog, acknowledged: { [ATLAS_ACKNOWLEDGED_KEY]: '0.25.0', [COMPANIONS_ACKNOWLEDGED_KEY]: { 'weather-fx': '1.3.0' } } });
    load('weather-fx', 'Example Weather', '1.3.0');
    await look();
    view('atlas-vtt');
    expect(fetch).not.toHaveBeenCalled();
    fireEvent.click(entry('Example Weather'));
    expect(screen.getByText('Loading the notes…')).toBeTruthy();
    await act(async () => {});
    expect(fetch).toHaveBeenCalledWith('https://raw.githubusercontent.com/rain/weather-fx/HEAD/CHANGELOG.md');
    expect(screen.getByText('Read them on GitHub').closest('a')!.getAttribute('href')).toBe('https://github.com/rain/weather-fx/releases/tag/1.5.0');

    answer = { status: 200, text: '# Changelog\n\n## 1.6.0\n- Later.\n\n## 1.5.0\n- Snow [docs](javascript:alert(1)) <img src=x onerror=alert(1)>\n\n## 1.4.0\n- Rain [more](https://rain.example/notes).\n\n## 1.3.0\n- Installed.' };
    fireEvent.click(entry('Atlas VTT'));
    fireEvent.click(entry('Example Weather'));
    await act(async () => {});
    expect(fetch).toHaveBeenCalledTimes(2);
    const page = document.querySelector('.atlas-updates__notes')!;
    expect([...page.querySelectorAll('.atlas-updates__release-version')].map((version) => version.textContent)).toEqual(['1.5.0', '1.4.0']);
    expect([...page.querySelectorAll('a')].map((link) => link.getAttribute('href'))).toEqual(['https://rain.example/notes']);
    expect(page.querySelector('img')).toBeNull();
    expect(page.textContent).toContain('<img src=x onerror=alert(1)>');

    fireEvent.click(entry('Atlas VTT'));
    fireEvent.click(entry('Example Weather'));
    await act(async () => {});
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('opens the earlier versions below, ending in the link to every version', async () => {
    const { view } = await openWindow();
    view();
    expect(screen.queryByText('Books in Atlas.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Earlier versions' }));
    expect(screen.getByText('Books in Atlas.')).toBeTruthy();
    expect(screen.getByText('Every version on the Atlas website').closest('a')!.getAttribute('href')).toBe('https://atlas-vtt.dev/changelog');
  });

  it('shows a part that signs in while it is open, and keeps the chosen one', async () => {
    const { view, load } = await openWindow({ acknowledged: { [ATLAS_ACKNOWLEDGED_KEY]: '0.24.0' } });
    view();
    expect(document.querySelector('.atlas-updates__side')).toBeNull();
    load('atlas-books', 'Atlas VTT - Books', '0.1.4');
    expect(entry('Books')).toBeTruthy();
    expect(entry('Atlas VTT').getAttribute('aria-current')).toBe('true');
    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('Atlas VTT');
  });

  it('opens on the part it is asked for, and the footer links, switch and Close do what they say', async () => {
    const { view, load, actions, look } = await openWindow({ published: { 'atlas-books': '0.2.0' } });
    load('atlas-books', 'Atlas VTT - Books', '0.1.4');
    await look();
    view('atlas-books');
    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('Books');
    const links = [...document.querySelectorAll('.atlas-updates__footer a')].map((link) => [link.textContent || link.getAttribute('aria-label'), link.getAttribute('href')]);
    expect(links).toEqual([
      ['Join the Discord', 'https://discord.gg/p8unR7zQVr'],
      ['Atlas Online', 'https://atlas-vtt.dev/online'],
      ['Atlas website', 'https://atlas-vtt.dev'],
      ['Support Atlas on Patreon', 'https://www.patreon.com/cw/atlas_vtt'],
      ['GitHub', 'https://github.com/atlas-vtt/atlas-vtt'],
    ]);
    fireEvent.click(screen.getByRole('switch'));
    expect(actions.setShowAfterUpdates).toHaveBeenCalledWith(false);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(actions.close).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
    expect(actions.checkAgain).toHaveBeenCalledOnce();
  });
});
