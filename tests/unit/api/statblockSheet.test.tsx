// @vitest-environment jsdom
import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { MotionGlobalConfig } from 'framer-motion';
import type { App } from 'obsidian';
import { createAtlasApi } from '../../../src/app/api/atlasApi';
import type { AtlasApi, StatblockSheetProps } from '../../../src/app/api/apiTypes';
import { releaseStatblockSheets } from '../../../src/app/api/statblockSheet';
import { serializeTemplate } from '../../../src/app/statblocks/format/templateFormat';
import { TemplateLibrary } from '../../../src/app/statblocks/library/TemplateLibrary';
import { TEMPLATE_FORMAT, type StatblockTemplate } from '../../../src/app/statblocks/model/templateTypes';
import { createInMemoryApp, type InMemoryApp } from '../../mocks/inMemoryVault';
import { stubLayout } from '../../mocks/jsdomLayout';

/** The library's tokens, by collection. */
const store = vi.hoisted(() => ({ tokens: [] as Array<Record<string, unknown>> }));
vi.mock('../../../src/app/services/AssetService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../src/app/services/AssetService')>();
  const assets = {
    initialize: async () => undefined,
    getCollections: async () => [{ id: 'campaign', name: 'Campaign' }, { id: 'books', name: 'Books' }],
    getAssets: async () => store.tokens,
    getTokenAssets: async () => store.tokens,
    findTokenAssetByImagePath: (path: string) => store.tokens.find((token) => token.imagePath === path) ?? null,
    loadedTokenAssets: () => store.tokens,
    onReconciled: () => () => undefined,
    getDefaultCollectionId: () => 'campaign',
    getCollectionSettings: () => ({ conditions: [] }),
  };
  return { ...actual, AssetService: { getInstance: () => assets } };
});
vi.mock('../../../src/app/services/AssetThumbnailService', () => ({
  AssetThumbnailService: { getInstance: () => ({
    stateOf: (asset: { thumbnailPath?: string }) => ({ path: asset.thumbnailPath, pending: false }),
    ensureThumbnails: () => undefined,
    onUpdated: () => () => undefined,
  }) },
}));
// The image workers have no Node build: vault images show without a thumbnail.
vi.mock('../../../src/app/packages/components/asset-manager/vault-images/vaultImageThumbnails', () => ({
  VaultImageThumbnails: class {
    peek = (): undefined => undefined;
    hold = () => (): void => undefined;
    reprioritize = (): void => undefined;
    load(): Promise<null> { return Promise.resolve(null); }
    dispose(): void {}
  },
}));

const HAG_ART = 'Art/hag.webp';
const WARDEN_NOTE = 'Bestiary/Marsh Warden.md';
const token = (id: string, name: string, imagePath: string, collection: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  id, name, imagePath, type: 'token', collection, tags: [], createdAt: 0, modifiedAt: 0, ...extra,
});
store.tokens = [
  token('hag', 'Bog Hag', HAG_ART, 'campaign'),
  token('warden', 'Marsh Warden', 'Art/warden.webp', 'campaign', { statblockPath: WARDEN_NOTE }),
  token('lich', 'Lich', 'Art/lich.webp', 'books', { showRing: false }),
];
const FILES = { [HAG_ART]: '', 'Art/warden.webp': '', 'Art/lich.webp': '', 'Art/plain.png': '' };

beforeAll(() => { MotionGlobalConfig.skipAnimations = true; });
afterAll(() => { MotionGlobalConfig.skipAnimations = false; });

const TEMPLATE: StatblockTemplate = {
  format: TEMPLATE_FORMAT,
  version: 1,
  id: 'thresholds-k7m2qa',
  fields: [
    { key: 'name', label: 'Name', type: 'text' },
    { key: 'major', label: 'Major', type: 'number' },
    { key: 'severe', label: 'Severe', type: 'number' },
  ],
  layout: {
    maxColumns: 1,
    blocks: [
      { id: 'title001', type: 'title', field: 'name', level: 1 },
      { id: 'metric01', type: 'metric', heading: 'Thresholds', fields: ['major', 'severe', ''] },
    ],
  },
};
/** The template as its file holds it. */
const TEMPLATE_VALUE: unknown = JSON.parse(serializeTemplate(TEMPLATE));
/** The template with a token Image block. */
const ART_TEMPLATE_VALUE: unknown = JSON.parse(serializeTemplate({
  ...TEMPLATE,
  fields: [...TEMPLATE.fields, { key: 'image', label: 'Image', type: 'text' }],
  layout: { ...TEMPLATE.layout, blocks: [{ id: 'image001', type: 'image', field: 'image', shape: 'token' }, ...TEMPLATE.layout.blocks] },
}));
const VALUES = { statblock: true, 'atlas-template': TEMPLATE.id, name: 'Marsh Warden', major: 8 };

const apps: App[] = [];
const hosts: HTMLElement[] = [];
afterEach(() => {
  releaseStatblockSheets();
  for (const host of hosts.splice(0)) host.remove();
  for (const app of apps.splice(0)) TemplateLibrary.release(app);
  vi.restoreAllMocks();
});

function setup(): { api: AtlasApi; host: HTMLElement; vault: InMemoryApp } {
  const vault = createInMemoryApp({ files: FILES });
  apps.push(vault.app);
  const host = document.body.createDiv();
  hosts.push(host);
  return { api: createAtlasApi(vault.app, () => vault.app, '1.0.0'), host, vault };
}

async function settle(): Promise<void> {
  await act(async () => { await Promise.resolve(); });
}

const card = (host: HTMLElement): HTMLElement | null => host.querySelector<HTMLElement>('.atlas-sb-pane-card');
const number = (host: HTMLElement, index: number): HTMLElement => host.querySelector<HTMLElement>(`[data-block-id="metric01"] [data-metric-index="${index}"]`)!;

const socket = (host: HTMLElement): HTMLButtonElement | null => host.querySelector<HTMLButtonElement>('.atlas-sb-token-socket');

const panel = (): HTMLElement | null => screen.queryByRole('dialog', { name: 'Token art' });
const trash = (host: HTMLElement): HTMLElement | null => within(host).queryByRole('button', { name: 'Remove art' });

/** A sheet with a token Image block and the plugin's art, opened on its token panel. */
async function withPanel(art: Partial<NonNullable<StatblockSheetProps['art']>> = {}): Promise<{ host: HTMLElement; vault: InMemoryApp; onChoose: ReturnType<typeof vi.fn>; onChange: ReturnType<typeof vi.fn>; dialog: HTMLElement }> {
  const { api, host, vault } = setup();
  const onChoose = vi.fn();
  const onChange = vi.fn();
  act(() => { api.statblocks.sheet(host, { template: ART_TEMPLATE_VALUE, values: VALUES, onChange, art: { src: null, onChoose, ...art } }); });
  await settle();
  await act(async () => { fireEvent.click(socket(host)!); });
  const dialog = await screen.findByRole('dialog', { name: 'Token art' });
  return { host, vault, onChoose, onChange, dialog };
}

describe('statblocks.sheet', () => {
  it('opens Atlas\'s token panel from the socket of a sheet with the plugin\'s art, listing the default collection\'s tokens', async () => {
    const { host, dialog } = await withPanel();
    expect(socket(host)?.classList.contains('atlas-sb-token-socket--empty')).toBe(true);
    expect(socket(host)?.getAttribute('aria-expanded')).toBe('true');
    expect(await within(dialog).findByRole('button', { name: 'Bog Hag' })).not.toBeNull();
    expect(within(dialog).queryByRole('button', { name: 'Lich' })).toBeNull();
    // Nothing of a note: no linked tokens, no ring button.
    expect(within(dialog).queryByRole('list')).toBeNull();
    expect(within(dialog).queryByRole('button', { name: /^Ring:/ })).toBeNull();
    expect(within(dialog).getAllByRole('radio').map((tab) => tab.textContent)).toEqual(['Tokens', 'Vault images']);
  });

  it('lists the tokens of the collection the plugin names', async () => {
    const { dialog } = await withPanel({ collectionId: 'books' });
    expect(await within(dialog).findByRole('button', { name: 'Lich' })).not.toBeNull();
    expect(within(dialog).queryByRole('button', { name: 'Bog Hag' })).toBeNull();
  });

  it('hands a token chosen in the panel to the plugin, with the note it links, and writes nothing', async () => {
    const { host, vault, onChoose, onChange, dialog } = await withPanel();
    const before = new Map(vault.files);
    await act(async () => { fireEvent.click(await within(dialog).findByRole('button', { name: 'Bog Hag' })); });
    await settle();
    expect(onChoose).toHaveBeenCalledWith({ kind: 'token', tokenId: 'hag', imagePath: HAG_ART, name: 'Bog Hag', linkedNote: null });
    expect(panel()).toBeNull();
    expect(document.activeElement).toBe(socket(host));

    await act(async () => { fireEvent.click(socket(host)!); });
    const again = await screen.findByRole('dialog', { name: 'Token art' });
    await act(async () => { fireEvent.click(await within(again).findByRole('button', { name: 'Marsh Warden' })); });
    await settle();
    expect(onChoose).toHaveBeenLastCalledWith({ kind: 'token', tokenId: 'warden', imagePath: 'Art/warden.webp', name: 'Marsh Warden', linkedNote: WARDEN_NOTE });
    expect(vault.files).toEqual(before);
    expect(onChange).not.toHaveBeenCalled();
  });

  describe('with the vault\'s images', () => {
    // jsdom has no layout: the virtual grid gets a box to show its first rows in.
    stubLayout({ width: 800, height: 600 });

    it('hands a vault image chosen in the panel to the plugin, and writes nothing', async () => {
      const { vault, onChoose, onChange, dialog } = await withPanel();
      const before = new Map(vault.files);
      await act(async () => { fireEvent.click(within(dialog).getByRole('radio', { name: 'Vault images' })); });
      await act(async () => { fireEvent.click(await within(dialog).findByRole('button', { name: 'plain' })); });
      await settle();
      expect(onChoose).toHaveBeenCalledWith({ kind: 'image', path: 'Art/plain.png' });
      expect(panel()).toBeNull();
      expect(vault.files).toEqual(before);
      expect(onChange).not.toHaveBeenCalled();
    });
  });

  it('shows the plugin\'s art, with a trash that hands the plugin no art, only while the socket holds art', async () => {
    const { api, host } = setup();
    const onChoose = vi.fn();
    let sheet!: ReturnType<AtlasApi['statblocks']['sheet']>;
    act(() => { sheet = api.statblocks.sheet(host, { template: ART_TEMPLATE_VALUE, values: VALUES, onChange: vi.fn(), art: { src: null, onChoose } }); });
    await settle();
    expect(trash(host)).toBeNull();
    act(() => { sheet.update({ template: ART_TEMPLATE_VALUE, values: VALUES, onChange: vi.fn(), art: { src: 'blob:art-1', onChoose } }); });
    await settle();
    expect(socket(host)?.classList.contains('atlas-sb-token-socket--empty')).toBe(false);
    expect(socket(host)?.querySelector('img')?.getAttribute('src')).toBe('blob:art-1');
    fireEvent.click(trash(host)!);
    expect(onChoose).toHaveBeenCalledWith({ kind: 'remove' });
    expect(panel()).toBeNull();
  });

  it('offers the plugin\'s own way to art over the panel\'s choices, which closes the panel', async () => {
    const run = vi.fn();
    const { dialog } = await withPanel({ pick: { label: 'Pick art from the book', run } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Pick art from the book' }));
    await settle();
    expect([run.mock.calls.length, panel()]).toEqual([1, null]);
  });

  it('shows no button for a way to art without a label', async () => {
    const { dialog } = await withPanel({ pick: { label: ' ', run: vi.fn() } });
    expect(dialog.querySelector('.atlas-sb-token-panel__pick')).toBeNull();
  });

  it('draws the art of a library token with that token\'s look, once the plugin names its file', async () => {
    const { api, host } = setup();
    const props = (imagePath?: string): StatblockSheetProps => ({ template: ART_TEMPLATE_VALUE, values: VALUES, onChange: vi.fn(), art: { src: 'blob:hag', onChoose: vi.fn(), ...(imagePath ? { imagePath } : {}) } });
    let sheet!: ReturnType<AtlasApi['statblocks']['sheet']>;
    const framed = (): boolean => !socket(host)!.querySelector('.atlas-token-portrait')!.classList.contains('atlas-token-portrait--unframed');
    const given = async (imagePath?: string): Promise<boolean> => {
      act(() => { sheet.update(props(imagePath)); });
      await settle();
      return framed();
    };
    act(() => { sheet = api.statblocks.sheet(host, props()); });
    expect([await given(), await given('Art/lich.webp'), await given('Art/plain.png')]).toEqual([true, false, true]);
  });

  it('keeps the socket inert without art, and drawing when the plugin\'s onChoose throws', async () => {
    const { api, host } = setup();
    act(() => { api.statblocks.sheet(host, { template: ART_TEMPLATE_VALUE, values: VALUES, onChange: vi.fn() }); });
    await settle();
    expect(socket(host)?.tabIndex).toBe(-1);
    expect(trash(host)).toBeNull();
    const other = document.body.createDiv();
    hosts.push(other);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    act(() => { api.statblocks.sheet(other, { template: ART_TEMPLATE_VALUE, values: VALUES, onChange: vi.fn(), art: { src: 'blob:art-1', onChoose: () => { throw new Error('boom'); } } }); });
    await settle();
    expect(() => fireEvent.click(trash(other)!)).not.toThrow();
    expect(card(other)?.textContent).toContain('Marsh Warden');
  });

  it('draws the note panel\'s card in the host, in the panel\'s element', async () => {
    const { api, host } = setup();
    act(() => { api.statblocks.sheet(host, { template: TEMPLATE_VALUE, values: VALUES, onChange: vi.fn() }); });
    await settle();
    const panel = host.querySelector('.atlas-vtt-plugin.atlas-sb-note-panel > .atlas-sb-note-panel__scroll');
    expect(panel?.querySelector('.atlas-statblock-editor .atlas-sb-pane .atlas-sb-pane-body .atlas-sb-pane-card')).toBe(card(host));
    expect(card(host)?.textContent).toContain('Marsh Warden');
    expect(number(host, 0).textContent).toContain('8');
    expect(host.querySelector('.atlas-sb-card-menu__button')).toBeNull();
  });

  it('calls onChange with all the values after an edit', async () => {
    const { api, host } = setup();
    const onChange = vi.fn();
    act(() => { api.statblocks.sheet(host, { template: TEMPLATE_VALUE, values: VALUES, onChange }); });
    await settle();
    fireEvent.click(number(host, 1));
    const input = screen.getByRole<HTMLInputElement>('textbox', { name: 'Severe' });
    fireEvent.change(input, { target: { value: '15' } });
    await act(async () => { fireEvent.keyDown(input, { key: 'Enter' }); });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith({ ...VALUES, severe: 15 });
    expect(number(host, 1).textContent).toContain('15');
  });

  it('draws new values in the same card, with the value being typed kept', async () => {
    const { api, host } = setup();
    const props: StatblockSheetProps = { template: TEMPLATE_VALUE, values: VALUES, onChange: vi.fn() };
    let handle!: ReturnType<AtlasApi['statblocks']['sheet']>;
    act(() => { handle = api.statblocks.sheet(host, props); });
    await settle();
    const drawn = card(host);
    fireEvent.click(number(host, 1));
    const input = screen.getByRole<HTMLInputElement>('textbox', { name: 'Severe' });
    fireEvent.change(input, { target: { value: '1' } });

    act(() => { handle.update({ ...props, values: { ...VALUES, major: 9 } }); });
    await settle();
    expect(card(host)).toBe(drawn);
    expect(number(host, 0).textContent).toContain('9');
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Severe' })).toBe(input);
    expect(input.value).toBe('1');
  });

  it('empties the host on destroy, once, and does nothing after', async () => {
    const { api, host } = setup();
    let handle!: ReturnType<AtlasApi['statblocks']['sheet']>;
    act(() => { handle = api.statblocks.sheet(host, { template: TEMPLATE_VALUE, values: VALUES, onChange: vi.fn() }); });
    await settle();
    act(() => { handle.destroy(); });
    expect(host.childElementCount).toBe(0);
    handle.destroy();
    handle.update({ template: TEMPLATE_VALUE, values: VALUES, onChange: vi.fn() });
    await settle();
    expect(host.childElementCount).toBe(0);
  });

  it('draws a library template named by its id', async () => {
    const { api, host } = setup();
    act(() => { api.statblocks.sheet(host, { templateId: 'builtin:cairn-creature', values: { name: 'Bog hag' }, onChange: vi.fn() }); });
    await settle();
    expect(card(host)?.textContent).toContain('Bog hag');
  });

  it('says why where the template cannot be drawn, and draws no card', async () => {
    const { api, host } = setup();
    act(() => { api.statblocks.sheet(host, { template: { format: 'not-a-template' }, values: VALUES, onChange: vi.fn() }); });
    await settle();
    expect(card(host)).toBeNull();
    expect(host.textContent).toContain('This file can\'t be read as a statblock template');

    const other = setup();
    act(() => { other.api.statblocks.sheet(other.host, { templateId: 'gone-x1y2z3', values: VALUES, onChange: vi.fn() }); });
    await settle();
    expect(card(other.host)).toBeNull();
    expect(other.host.textContent).toContain('gone-x1y2z3');
  });

  it('takes nothing it cannot use: no element, props without values or onChange', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { api, host } = setup();
    const lost = api.statblocks.sheet(null as never, { template: TEMPLATE_VALUE, values: VALUES, onChange: vi.fn() });
    expect(() => { lost.update({} as never); lost.destroy(); }).not.toThrow();
    act(() => { api.statblocks.sheet(host, { template: TEMPLATE_VALUE, values: 5, onChange: vi.fn() } as never); });
    act(() => { api.statblocks.sheet(host, { template: TEMPLATE_VALUE, values: VALUES } as never); });
    await settle();
    expect(card(host)).toBeNull();
    expect(error).toHaveBeenCalledTimes(3);
  });

  it('keeps an edit when the plugin\'s onChange throws', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { api, host } = setup();
    act(() => { api.statblocks.sheet(host, { template: TEMPLATE_VALUE, values: VALUES, onChange: () => { throw new Error('plugin bug'); } }); });
    await settle();
    fireEvent.click(number(host, 1));
    const input = screen.getByRole<HTMLInputElement>('textbox', { name: 'Severe' });
    fireEvent.change(input, { target: { value: '15' } });
    await act(async () => { fireEvent.keyDown(input, { key: 'Enter' }); });
    expect(number(host, 1).textContent).toContain('15');
  });
});
