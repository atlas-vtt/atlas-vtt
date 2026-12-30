// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TokenCreator } from '../../src/app/packages/components/asset-manager/TokenCreator';
import { discardCreatorDrafts } from '../../src/app/packages/components/asset-manager/token-creator/creatorDraft';
import { AtlasUIContext } from '../../src/app/react/root/AtlasUIContext';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { stubLayout } from '../mocks/jsdomLayout';
const fake = vi.hoisted(() => ({ save: vi.fn(), service: {}, scan: vi.fn() }));
vi.mock('../../src/app/packages/components/asset-manager/token-creator/useAssetCatalog', () => ({ useAssetCatalog: () => ({ assetService: fake.service, collections: [{ id: 'default', name: 'Default' }] }) }));
vi.mock('../../src/app/packages/components/asset-manager/token-creator/useAssetTags', () => ({ useAssetTags: () => ({ tags: ['Enemy'], createTag: vi.fn(), isCreatingTag: false }) }));
vi.mock('../../src/app/services/StatblockTokenImportService', () => ({ StatblockTokenImportService: class { scan = fake.scan; } }));
vi.mock('../../src/app/packages/components/asset-manager/token-creator/saveTokenPreviews', () => ({ saveTokenPreviews: fake.save }));
vi.mock('../../src/app/packages/components/asset-manager/token-creator/tokenImages', () => ({ convertForPreview: async () => ({ image: new Blob(['art']), thumbnail: null, preview: null, sourcePreview: null }) }));
stubLayout({ width: 800, height: 600 });
afterEach(() => {
  cleanup();
  discardCreatorDrafts();
});
beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  URL.createObjectURL = vi.fn(() => 'blob:preview');
  URL.revokeObjectURL = vi.fn();
  fake.scan.mockResolvedValue([{ name: 'Goblin', path: 'Bestiary/Goblin.md', imagePath: 'goblin.webp', status: 'ready', detail: 'Ready', layoutName: 'Basic 5e Layout' }]);
  fake.save.mockResolvedValue(2);
});

it('stages statblocks beside uploads and applies ring and tag edits to the same cards', async () => {
  const { app } = createInMemoryApp({ files: { 'goblin.webp': 'art' } });
  // The creator's Statblocks row lists the vault's templates, read once the layout is ready.
  app.workspace = { trigger: vi.fn(), onLayoutReady: vi.fn() };
  app.vault.readBinary = vi.fn(async () => new Uint8Array([1]).buffer);
  app.vault.getResourcePath = (file: { path: string }) => file.path;
  const { container } = render(<AtlasUIContext.Provider value={{ app, view: null, pixiApp: null, renderer: null }}><TokenCreator isOpen onClose={vi.fn()} /></AtlasUIContext.Provider>);
  fireEvent.change(container.querySelector('input[type=file]')!, { target: { files: [new File(['art'], 'Wolf.png', { type: 'image/png' })] } });
  await screen.findByDisplayValue('Wolf');
  fireEvent.click(screen.getByRole('button', { name: 'Statblock notes' }));
  await screen.findByLabelText('System / layout');
  expect(fake.scan).toHaveBeenCalledWith(expect.any(AbortSignal), expect.any(Function), 'default');
  fireEvent.click(screen.getByRole('button', { name: 'Add 1 to import' }));
  await screen.findByDisplayValue('Goblin');
  expect(screen.getAllByRole('dialog')).toHaveLength(1);
  expect(container.querySelectorAll('.atlas-token-card')).toHaveLength(2);
  await waitFor(() => expect(container.querySelectorAll('.atlas-token-card__busy')).toHaveLength(0));
  // The sidebar changes what is selected: both cards, then Goblin alone.
  const ring = (name: string): HTMLElement => screen.getByRole('radio', { name });
  await waitFor(() => expect(ring('Stone').getAttribute('aria-checked')).toBe('true'));
  fireEvent.click(ring('No ring'));
  await waitFor(() => expect(ring('No ring').getAttribute('aria-checked')).toBe('true'));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Select Wolf' }));
  fireEvent.click(ring('Stone'));
  await waitFor(() => expect(ring('Stone').getAttribute('aria-checked')).toBe('true'));
  // A colour for the mixed selection changes the colour alone: each card keeps its ring.
  fireEvent.click(screen.getByRole('button', { name: 'All' }));
  expect(screen.getAllByRole('radio', { checked: true }).filter((tile) => tile.closest('.atlas-ring-tiles'))).toHaveLength(0);
  fireEvent.click(screen.getByRole('button', { name: 'Blue' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Select Wolf' }));
  fireEvent.keyDown(screen.getByRole('button', { name: 'Add tags' }), { key: 'Enter' });
  fireEvent.click(await screen.findByRole('option', { name: 'Enemy' }));
  fireEvent.click(screen.getByRole('button', { name: /Create.*↵/ }));
  await waitFor(() => expect(fake.save).toHaveBeenCalled());
  const queued = fake.save.mock.lastCall![0].previews;
  expect(queued.map((p: { name: string; showRing: boolean; look?: object; tags: string[]; statblockPath?: string }) => ({ name: p.name, showRing: p.showRing, look: p.look, tags: p.tags, statblockPath: p.statblockPath }))).toEqual([
    { name: 'Wolf', showRing: false, look: { depth: true, ring: null, colour: '#086ddd' }, tags: [], statblockPath: undefined },
    { name: 'Goblin', showRing: true, look: { depth: true, ring: 'atlas:iron', colour: '#086ddd' }, tags: ['Enemy'], statblockPath: 'Bestiary/Goblin.md' },
  ]);
});

it('shows the size and zoom the selected cards have, says where they differ, and gives all of them a change', async () => {
  const { app } = createInMemoryApp();
  app.workspace = { trigger: vi.fn(), onLayoutReady: vi.fn() };
  const { container } = render(<AtlasUIContext.Provider value={{ app, view: null, pixiApp: null, renderer: null }}><TokenCreator isOpen onClose={vi.fn()} /></AtlasUIContext.Provider>);
  const rail = container.querySelector<HTMLElement>('.atlas-token-creator__rail')!;
  const shown = (): (string | null | undefined)[] => ['.atlas-setting-dropdown', '.atlas-token-creator__value'].map((part) => rail.querySelector(part)?.textContent);
  const group = [...rail.querySelectorAll('.atlas-token-creator__group')].at(-1)!;
  // Nothing to change yet: the controls stand there greyed out.
  expect(group.getAttribute('aria-disabled')).toBe('true');
  fireEvent.change(container.querySelector('input[type=file]')!, { target: { files: ['Wolf', 'Bear'].map((name) => new File(['art'], `${name}.png`, { type: 'image/png' })) } });
  await screen.findByDisplayValue('Bear');
  await waitFor(() => expect(container.querySelectorAll('.atlas-token-card__busy')).toHaveLength(0));
  expect(group.getAttribute('aria-disabled')).toBeNull();
  expect(shown()).toEqual(['Medium (1×1)', '100%']);
  fireEvent.click(container.querySelectorAll('.atlas-token-card__zoom-btn')[1]!);
  await waitFor(() => expect(shown()).toEqual(['Medium (1×1)', 'Mixed']));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Select Bear' }));
  const one = shown()[1];
  expect(one).not.toBe('100%');
  expect(one).not.toBe('Mixed');
  fireEvent.click(screen.getByRole('checkbox', { name: 'Select Bear' }));
  fireEvent.click([...rail.querySelectorAll('.atlas-token-creator__slider-row .btn')].at(-1)!);
  await waitFor(() => expect(shown()[1]).toMatch(/%$/));
  expect(new Set([...container.querySelectorAll('.atlas-token-card__zoom-value')].map((value) => value.textContent))).toEqual(new Set([shown()[1]]));
});

it('preserves edited tags and ring choice when replacing a token image', async () => {
  const { app } = createInMemoryApp();
  app.workspace = { trigger: vi.fn() };
  const { container } = render(<AtlasUIContext.Provider value={{ app, view: null, pixiApp: null, renderer: null }}><TokenCreator isOpen onClose={vi.fn()} editTokens={[{ id: 'existing', name: 'Goblin', imageUrl: 'goblin.webp', tags: ['Enemy'], showRing: false }]} /></AtlasUIContext.Provider>);
  fireEvent.change(container.querySelector('input[type=file]')!, { target: { files: [new File(['art'], 'Replacement.png', { type: 'image/png' })] } });
  await waitFor(() => expect(container.querySelector('.atlas-token-card__pending')).toBeNull());
  await waitFor(() => expect(screen.getByRole('radio', { name: 'No ring' }).getAttribute('aria-checked')).toBe('true'));
  expect([...container.querySelectorAll('.atlas-token-creator__chip')].map((chip) => chip.textContent)).toEqual(['Enemy']);
});

it.each([
  { edited: undefined, kept: 'Goblin' },
  { edited: 'Goblin chief', kept: 'Goblin chief' },
])('keeps the token\'s name, $kept, when its art is replaced', async ({ edited, kept }) => {
  const { app } = createInMemoryApp();
  app.workspace = { trigger: vi.fn() };
  const { container } = render(<AtlasUIContext.Provider value={{ app, view: null, pixiApp: null, renderer: null }}><TokenCreator isOpen onClose={vi.fn()} editTokens={[{ id: 'existing', name: 'Goblin', imageUrl: 'goblin.webp', tags: [], showRing: true }]} /></AtlasUIContext.Provider>);
  if (edited) fireEvent.change(screen.getByDisplayValue('Goblin'), { target: { value: edited } });
  const replacement = new File(['art'], 'Replacement.png', { type: 'image/png' });
  fireEvent.change(container.querySelector('input[type=file]')!, { target: { files: [replacement] } });
  await waitFor(() => expect(container.querySelectorAll('.atlas-token-card__busy')).toHaveLength(0));
  fireEvent.click(screen.getByRole('button', { name: /Update/ }));
  await waitFor(() => expect(fake.save).toHaveBeenCalled());
  expect(fake.save.mock.lastCall![0].previews).toEqual([expect.objectContaining({ name: kept, file: replacement })]);
  // It is no new token: flat before, it stays flat.
  expect(fake.save.mock.lastCall![0].previews[0].look).toBeUndefined();
});

it('Escape dismisses the layout menu before closing the importer over an active map', async () => {
  const { app } = createInMemoryApp();
  const onClose = vi.fn();
  render(<>
    <div className="workspace-leaf mod-active"><div className="atlas-react-ui-container" /></div>
    <AtlasUIContext.Provider value={{ app, view: null, pixiApp: null, renderer: null }}>
      <TokenCreator isOpen onClose={onClose} initialSource="statblocks" />
    </AtlasUIContext.Provider>
  </>);
  const trigger = await screen.findByRole('button', { name: 'System / layout' });
  fireEvent.keyDown(trigger, { key: 'Enter' });
  fireEvent.keyDown(await screen.findByRole('menu'), { key: 'Escape' });
  expect(onClose).not.toHaveBeenCalled();
  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
});

it('leaves every key to the picker of a vault picture over it, and has them again once that is gone', () => {
  const { app } = createInMemoryApp();
  const onClose = vi.fn();
  render(<>
    <div className="workspace-leaf mod-active"><div className="atlas-react-ui-container" /></div>
    <div className="modal-container atlas-vault-picture-picker"><input aria-label="Picker" /></div>
    <AtlasUIContext.Provider value={{ app, view: null, pixiApp: null, renderer: null }}>
      <TokenCreator isOpen onClose={onClose} />
    </AtlasUIContext.Provider>
  </>);
  fireEvent.keyDown(screen.getByRole('textbox', { name: 'Picker' }), { key: 'Escape' });
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.keyDown(document.body, { key: 'Escape' });
  expect(onClose).toHaveBeenCalledTimes(1);
});

it('makes maps of vault images through the same preview cards as uploads', async () => {
  const { app } = createInMemoryApp({ files: { 'Maps/Cave.jpg': 'map', 'atlas-vtt/assets/cave.webp': 'own' } });
  app.workspace = { trigger: vi.fn() };
  const { container } = render(<AtlasUIContext.Provider value={{ app, view: null, pixiApp: null, renderer: null }}><TokenCreator isOpen mode="map" onClose={vi.fn()} /></AtlasUIContext.Provider>);
  expect(screen.queryByRole('button', { name: 'Fantasy Statblocks' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Vault images' }));
  expect(screen.queryByRole('checkbox', { name: 'Select cave' })).toBeNull();
  // Pressed again, the row closes its list.
  expect(screen.getByRole('button', { name: 'Vault images' }).getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(screen.getByRole('button', { name: 'Vault images' }));
  expect(screen.queryByRole('checkbox', { name: 'Select Cave' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Vault images' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Select Cave' }));
  fireEvent.click(screen.getByRole('button', { name: 'Add 1 to import' }));
  await screen.findByDisplayValue('Cave');
  expect(container.querySelectorAll('.atlas-token-card')).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Vault images' }));
  expect((screen.getByRole('checkbox', { name: 'Select Cave' }) as HTMLInputElement).disabled).toBe(true);
});

describe('a save its creator was closed during', () => {
  /** A creator that started saving Wolf and was closed; the save ends with `finish(saved)`. */
  async function closedWhileSaving(onClose = vi.fn()) {
    const { app } = createInMemoryApp();
    app.workspace = { trigger: vi.fn(), onLayoutReady: vi.fn() };
    let finish!: (saved: number) => void;
    fake.save.mockImplementationOnce(() => new Promise<number>((resolve) => { finish = resolve; }));
    const open = (close: () => void): ReturnType<typeof render> => render(<AtlasUIContext.Provider value={{ app, view: null, pixiApp: null, renderer: null }}><TokenCreator isOpen onClose={close} /></AtlasUIContext.Provider>);
    const first = open(onClose);
    fireEvent.change(first.container.querySelector('input[type=file]')!, { target: { files: [new File(['art'], 'Wolf.png', { type: 'image/png' })] } });
    await screen.findByDisplayValue('Wolf');
    await waitFor(() => expect(first.container.querySelectorAll('.atlas-token-card__busy')).toHaveLength(0));
    fireEvent.click(screen.getByRole('button', { name: /Create.*↵/ }));
    await waitFor(() => expect(fake.save).toHaveBeenCalledTimes(1));
    first.unmount();
    return { open, finish: (saved: number) => act(async () => { finish(saved); }) };
  }

  it('keeps Create off in a creator opened before it ends, and on again once it ended', async () => {
    const { open, finish } = await closedWhileSaving();
    open(vi.fn());
    const create = screen.getByRole('button', { name: /Create.*↵/ }) as HTMLButtonElement;
    expect(create.disabled).toBe(true);
    await finish(0);
    await screen.findByDisplayValue('Wolf');
    await waitFor(() => expect(create.disabled).toBe(false));
  });

  it('shows a creator opened before it ends loading, never a preview it stores, and then only the others', async () => {
    const { app } = createInMemoryApp();
    app.workspace = { trigger: vi.fn(), onLayoutReady: vi.fn() };
    let store!: (names: string[]) => Promise<void>;
    fake.save.mockImplementationOnce((options: { previews: { id: string; name: string }[]; onSaved: (ids: string[]) => void }) => new Promise<number>((resolve) => {
      store = async (names) => act(async () => {
        options.onSaved(options.previews.filter(p => names.includes(p.name)).map(p => p.id));
        resolve(names.length);
      });
    }));
    const open = (): ReturnType<typeof render> => render(<AtlasUIContext.Provider value={{ app, view: null, pixiApp: null, renderer: null }}><TokenCreator isOpen onClose={vi.fn()} /></AtlasUIContext.Provider>);
    const first = open();
    fireEvent.change(first.container.querySelector('input[type=file]')!, { target: { files: ['Wolf', 'Bear'].map(name => new File(['art'], `${name}.png`, { type: 'image/png' })) } });
    await screen.findByDisplayValue('Bear');
    await waitFor(() => expect(first.container.querySelectorAll('.atlas-token-card__busy')).toHaveLength(0));
    fireEvent.click(screen.getByRole('button', { name: /Create.*↵/ }));
    await waitFor(() => expect(fake.save).toHaveBeenCalledTimes(1));
    first.unmount();

    const again = open();
    const whileSaving = {
      listed: ['Wolf', 'Bear'].filter(name => screen.queryByDisplayValue(name)),
      footer: again.container.querySelector('.atlas-token-creator__footer')!.textContent,
      loading: again.container.querySelector('.atlas-token-creator__previews .atlas-skeleton') !== null,
      createOff: (screen.getByRole('button', { name: /Create.*↵/ }) as HTMLButtonElement).disabled,
    };
    await store(['Wolf']);
    expect(whileSaving).toEqual({ listed: [], footer: expect.not.stringMatching(/ready/), loading: true, createOff: true });
    await screen.findByDisplayValue('Bear');
    expect(screen.queryByDisplayValue('Wolf')).toBeNull();
    await waitFor(() => expect((screen.getByRole('button', { name: /Create.*↵/ }) as HTMLButtonElement).disabled).toBe(false));
  });

  it('shows a creator opened before it ends loading in its own pane, whatever it stores meanwhile, with the rail at rest', async () => {
    const { app } = createInMemoryApp();
    app.workspace = { trigger: vi.fn(), onLayoutReady: vi.fn() };
    let storeAll!: () => Promise<void>;
    let finish!: () => Promise<void>;
    fake.save.mockImplementationOnce((options: { previews: { id: string }[]; onSaved: (ids: string[]) => void }) => new Promise<number>((resolve) => {
      storeAll = async () => act(async () => { options.onSaved(options.previews.map(p => p.id)); });
      finish = async () => act(async () => { resolve(options.previews.length); });
    }));
    const open = (onClose = vi.fn()): ReturnType<typeof render> => render(<AtlasUIContext.Provider value={{ app, view: null, pixiApp: null, renderer: null }}><TokenCreator isOpen onClose={onClose} /></AtlasUIContext.Provider>);
    const first = open();
    fireEvent.change(first.container.querySelector('input[type=file]')!, { target: { files: ['Wolf', 'Bear'].map(name => new File(['art'], `${name}.png`, { type: 'image/png' })) } });
    await screen.findByDisplayValue('Bear');
    await waitFor(() => expect(first.container.querySelectorAll('.atlas-token-card__busy')).toHaveLength(0));
    fireEvent.click(screen.getByRole('button', { name: /Create.*↵/ }));
    await waitFor(() => expect(fake.save).toHaveBeenCalledTimes(1));
    first.unmount();

    const onClose = vi.fn();
    const again = open(onClose);
    const rail = again.container.querySelector('.atlas-token-creator__rail')!;
    const shown = (): Record<string, unknown> => ({
      placeholders: again.container.querySelectorAll('.atlas-token-creator__grid-skeleton .atlas-token-card').length > 0,
      empty: again.container.querySelector('.atlas-token-creator__empty') !== null,
      status: screen.queryByRole('status')?.textContent ?? null,
      railInert: rail.hasAttribute('inert'),
      railCountsDrafts: rail.textContent?.includes('Selection') ?? false,
      discard: screen.queryByRole('button', { name: 'Discard' }) !== null,
    });
    const atRest = { placeholders: true, empty: false, status: 'Loading tokens', railInert: true, railCountsDrafts: false, discard: false };
    const whileItSaves = shown();
    await storeAll();
    expect({ whileItSaves, onceItStoredAll: shown() }).toEqual({ whileItSaves: atRest, onceItStoredAll: atRest });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    await finish();
  });

  it('closes no creator once it stored every preview', async () => {
    const closeFirst = vi.fn();
    const { open, finish } = await closedWhileSaving(closeFirst);
    open(vi.fn());
    await finish(1);
    expect(closeFirst).not.toHaveBeenCalled();
  });
});

it('shows no finished step in the footer when a save stored none of its previews', async () => {
  const { app } = createInMemoryApp();
  app.workspace = { trigger: vi.fn(), onLayoutReady: vi.fn() };
  // Long enough for the footer to show the step, as a save of a large map is.
  fake.save.mockImplementationOnce(() => new Promise<number>((resolve) => { window.setTimeout(() => resolve(0), 400); }));
  const { container } = render(<AtlasUIContext.Provider value={{ app, view: null, pixiApp: null, renderer: null }}><TokenCreator isOpen onClose={vi.fn()} /></AtlasUIContext.Provider>);
  fireEvent.change(container.querySelector('input[type=file]')!, { target: { files: [new File(['art'], 'Wolf.png', { type: 'image/png' })] } });
  await screen.findByDisplayValue('Wolf');
  await waitFor(() => expect(container.querySelectorAll('.atlas-token-card__busy')).toHaveLength(0));
  fireEvent.click(screen.getByRole('button', { name: /Create.*↵/ }));
  await screen.findByText('Creating tokens');
  await waitFor(() => expect(screen.queryByText('Creating…')).toBeNull());
  const footer = container.querySelector('.atlas-token-creator__footer')!;
  expect(footer.querySelector('.atlas-progress-status__check')).toBeNull();
  expect(footer.textContent).not.toContain('Creating tokens');
});

describe('the footer after a save that stored fewer previews than it was given', () => {
  async function saveStoring(saved: number, names: string[]): Promise<{ before: string; after: string; tick: boolean }> {
    const { app } = createInMemoryApp();
    app.workspace = { trigger: vi.fn(), onLayoutReady: vi.fn() };
    fake.save.mockImplementationOnce(() => new Promise<number>((resolve) => { window.setTimeout(() => resolve(saved), 400); }));
    const { container } = render(<AtlasUIContext.Provider value={{ app, view: null, pixiApp: null, renderer: null }}><TokenCreator isOpen onClose={vi.fn()} /></AtlasUIContext.Provider>);
    fireEvent.change(container.querySelector('input[type=file]')!, { target: { files: names.map(name => new File(['art'], `${name}.png`, { type: 'image/png' })) } });
    await screen.findByDisplayValue(names[names.length - 1]!);
    await waitFor(() => expect(container.querySelectorAll('.atlas-token-card__busy')).toHaveLength(0));
    const footer = container.querySelector('.atlas-token-creator__footer .atlas-token-creator__status')!;
    await waitFor(() => expect(footer.querySelector('.atlas-progress-status')).toBeNull());
    const before = footer.textContent ?? '';
    fireEvent.click(screen.getByRole('button', { name: /Create.*↵/ }));
    await screen.findByText('Creating tokens');
    await waitFor(() => expect(screen.queryByText('Creating…')).toBeNull());
    return { before, after: footer.textContent ?? '', tick: footer.querySelector('.atlas-progress-status__check') !== null };
  }

  it('says what it said before the save when the save stored none', async () => {
    expect(await saveStoring(0, ['Wolf'])).toEqual({ before: '1 token ready', after: '1 token ready', tick: false });
  });

  it('says how many it stored when the save stored some', async () => {
    expect(await saveStoring(1, ['Wolf', 'Bear'])).toEqual({ before: '2 tokens ready', after: 'Saved 1 of 2. The others stay here so you can try again.', tick: false });
  });
});
