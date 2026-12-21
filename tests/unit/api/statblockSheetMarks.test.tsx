// @vitest-environment jsdom
import { act, fireEvent, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { MotionGlobalConfig } from 'framer-motion';
import type { App } from 'obsidian';
import { createAtlasApi } from '../../../src/app/api/atlasApi';
import type { AtlasApi, StatblockSheetProps } from '../../../src/app/api/apiTypes';
import { releaseStatblockSheets } from '../../../src/app/api/statblockSheet';
import { serializeTemplate } from '../../../src/app/statblocks/format/templateFormat';
import { TemplateLibrary } from '../../../src/app/statblocks/library/TemplateLibrary';
import { TEMPLATE_FORMAT, type StatblockTemplate } from '../../../src/app/statblocks/model/templateTypes';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

vi.mock('../../../src/app/services/AssetService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../src/app/services/AssetService')>();
  const assets = {
    initialize: async () => undefined,
    getCollections: async () => [],
    getAssets: async () => [],
    getTokenAssets: async () => [],
    findTokenAssetByImagePath: () => null,
    loadedTokenAssets: () => [],
    onReconciled: () => () => undefined,
    getDefaultCollectionId: () => null,
    getCollectionSettings: () => ({ conditions: [] }),
  };
  return { ...actual, AssetService: { getInstance: () => assets } };
});

beforeAll(() => { MotionGlobalConfig.skipAnimations = true; });
afterAll(() => { MotionGlobalConfig.skipAnimations = false; });

const TEMPLATE: StatblockTemplate = {
  format: TEMPLATE_FORMAT,
  version: 1,
  id: 'marked-q4w8e2',
  fields: [
    { key: 'name', label: 'Name', type: 'text' },
    { key: 'ac', label: 'AC', type: 'number' },
    { key: 'speed', label: 'Speed', type: 'text' },
    { key: 'stats', label: 'Abilities', type: 'scores', addRows: false, addColumns: false, slots: ['Str', 'Dex', 'Con'] },
    { key: 'saves', label: 'Saves', type: 'pairs' },
  ],
  layout: {
    maxColumns: 1,
    blocks: [
      { id: 'title001', type: 'title', field: 'name', level: 1 },
      { id: 'statac01', type: 'stat', field: 'ac', label: 'AC', look: 'run-in' },
      { id: 'statsp01', type: 'stat', field: 'speed', label: 'Speed', look: 'run-in' },
      { id: 'scores01', type: 'scores', field: 'stats', orientation: 'table' },
      { id: 'pairs001', type: 'pairs', field: 'saves', label: 'Saves' },
    ],
  },
};
const TEMPLATE_VALUE: unknown = JSON.parse(serializeTemplate(TEMPLATE));
const VALUES = { name: 'Marsh Warden', ac: 15, speed: '30 ft.', stats: [16, 12, 14], saves: { dexterity: 3 } };

const apps: App[] = [];
const hosts: HTMLElement[] = [];
afterEach(() => {
  releaseStatblockSheets();
  for (const host of hosts.splice(0)) host.remove();
  for (const app of apps.splice(0)) TemplateLibrary.release(app);
  vi.restoreAllMocks();
});

async function sheet(props: Partial<StatblockSheetProps>): Promise<{ host: HTMLElement; handle: ReturnType<AtlasApi['statblocks']['sheet']> }> {
  const vault = createInMemoryApp();
  apps.push(vault.app);
  const host = document.body.createDiv();
  hosts.push(host);
  const api = createAtlasApi(vault.app, () => vault.app, '1.0.0');
  let handle!: ReturnType<AtlasApi['statblocks']['sheet']>;
  act(() => { handle = api.statblocks.sheet(host, { template: TEMPLATE_VALUE, values: VALUES, onChange: vi.fn(), ...props }); });
  await act(async () => { await Promise.resolve(); });
  return { host, handle };
}

const block = (host: HTMLElement, id: string): HTMLElement => host.querySelector<HTMLElement>(`[data-block-id="${id}"]`)!;
const slot = (host: HTMLElement, id: string): HTMLElement => block(host, id).querySelector<HTMLElement>('.atlas-sb-pane-slot')!;
const cell = (host: HTMLElement, col: number): HTMLElement => block(host, 'scores01').querySelector<HTMLElement>(`[data-table-row="0"][data-table-col="${col}"]`)!;
const markKeys = (host: HTMLElement): (string | null)[] => [...host.querySelectorAll('.atlas-sb-field-mark')].map((mark) => mark.getAttribute('data-mark'));

describe('statblocks.sheet marks', () => {
  it('shows a mark beside each marked value only, a Table\'s on its cell, a part of a value on the value', async () => {
    const marks = { ac: { text: 'The armour class is doubtful.' }, 'stats.1': { text: 'Dexterity is doubtful.' }, 'saves.dexterity': { text: 'The save is doubtful.' } };
    const { host } = await sheet({ marks, onAccept: vi.fn() });
    expect(markKeys(host).sort()).toEqual(['ac', 'saves.dexterity', 'stats.1']);
    expect(within(block(host, 'statac01')).getByRole('img', { name: 'The armour class is doubtful.' })).not.toBeNull();
    expect(within(cell(host, 1)).getByRole('img', { name: 'Dexterity is doubtful.' })).not.toBeNull();
    expect(cell(host, 0).querySelector('.atlas-sb-field-mark')).toBeNull();
    expect(within(block(host, 'pairs001')).getByRole('img', { name: 'The save is doubtful.' })).not.toBeNull();
    expect(block(host, 'statsp01').querySelector('.atlas-sb-field-mark')).toBeNull();
    expect(within(host).getAllByRole('button', { name: 'Mark as correct' })).toHaveLength(3);
  });

  it('shows a mark on a column the Table does not have beside the whole Table', async () => {
    const { host } = await sheet({ marks: { 'stats.7': { text: 'A seventh score?' } } });
    const mark = block(host, 'scores01').querySelector('.atlas-sb-field-mark');
    expect(mark?.getAttribute('data-mark')).toBe('stats.7');
    expect(mark?.closest('[data-table-col]')).toBeNull();
  });

  it('calls onAccept with the key of the mark whose check was pressed, and starts no editing', async () => {
    const onAccept = vi.fn();
    const { host } = await sheet({ marks: { ac: { text: 'AC?' }, 'stats.2': { text: 'Con?' } }, onAccept });
    fireEvent.click(within(cell(host, 2)).getByRole('button', { name: 'Mark as correct' }));
    expect(onAccept).toHaveBeenCalledWith('stats.2');
    fireEvent.click(within(block(host, 'statac01')).getByRole('button', { name: 'Mark as correct' }));
    expect(onAccept).toHaveBeenLastCalledWith('ac');
    expect(host.querySelector('.atlas-sb-pane-editor, input')).toBeNull();
  });

  it('shows no check without onAccept', async () => {
    const { host } = await sheet({ marks: { ac: { text: 'AC?' } } });
    expect(markKeys(host)).toEqual(['ac']);
    expect(within(host).queryByRole('button', { name: 'Mark as correct' })).toBeNull();
  });

  it('tells onHover the key of the value under the pointer, a Table\'s by its cell, once per change, and null when it leaves', async () => {
    const onHover = vi.fn();
    const { host } = await sheet({ onHover });
    fireEvent.pointerOver(slot(host, 'statac01'));
    fireEvent.pointerOver(slot(host, 'statac01').firstElementChild ?? slot(host, 'statac01'));
    expect(onHover.mock.calls).toEqual([['ac']]);
    fireEvent.pointerLeave(slot(host, 'statac01'));
    fireEvent.pointerOver(cell(host, 1));
    fireEvent.pointerLeave(slot(host, 'scores01'));
    fireEvent.pointerOver(slot(host, 'pairs001'));
    expect(onHover.mock.calls).toEqual([['ac'], [null], ['stats.1'], [null], ['saves']]);
  });

  it('tells onHover the value a block is about from its label and from a part it works out, and null off the blocks', async () => {
    const worked = { ...TEMPLATE, layout: { ...TEMPLATE.layout, blocks: [...TEMPLATE.layout.blocks, { id: 'twice001', type: 'stat', field: 'ac', label: 'Twice', look: 'run-in', pattern: '{=ac * 2}' }] } } as StatblockTemplate;
    const onHover = vi.fn();
    const { host } = await sheet({ template: JSON.parse(serializeTemplate(worked)), onHover });
    fireEvent.pointerOver(within(block(host, 'statsp01')).getByText('Speed'));
    fireEvent.pointerOver(slot(host, 'twice001'));
    fireEvent.pointerOver(within(block(host, 'twice001')).getByText('Twice'));
    fireEvent.pointerLeave(host.querySelector('[data-block-id]')!.closest('.atlas-sb-pane-card') ?? host.firstElementChild!);
    expect(onHover.mock.calls).toEqual([['speed'], ['ac'], [null]]);
  });

  it('keeps drawing and editing where onAccept or onHover throws', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const boom = (): never => { throw new Error('plugin bug'); };
    const { host } = await sheet({ marks: { ac: { text: 'AC?' } }, onAccept: boom, onHover: boom });
    expect(() => {
      fireEvent.pointerOver(slot(host, 'statac01'));
      fireEvent.click(within(host).getByRole('button', { name: 'Mark as correct' }));
    }).not.toThrow();
    expect(error).toHaveBeenCalledTimes(2);
    expect(block(host, 'statac01').textContent).toContain('15');
  });

  it('changes nothing without marks or callbacks: no mark, no wrapper, the same values', async () => {
    const plain = await sheet({});
    const marked = await sheet({ marks: {} });
    for (const { host } of [plain, marked]) {
      expect(host.querySelector('.atlas-sb-field-mark, .atlas-sb-field-hover')).toBeNull();
      expect(block(host, 'scores01').textContent).toContain('16');
    }
    expect(plain.host.querySelector('.atlas-sb-pane-card')?.innerHTML).toBe(marked.host.querySelector('.atlas-sb-pane-card')?.innerHTML);
  });

  it('takes away a mark the plugin no longer hands in', async () => {
    const props = { marks: { ac: { text: 'AC?' } }, onAccept: vi.fn() };
    const { host, handle } = await sheet(props);
    expect(markKeys(host)).toEqual(['ac']);
    act(() => { handle.update({ template: TEMPLATE_VALUE, values: VALUES, onChange: vi.fn(), marks: {}, onAccept: props.onAccept }); });
    await act(async () => { await Promise.resolve(); });
    expect(markKeys(host)).toEqual([]);
  });

  it('shows a mark in the changed tone as a dot that says the change, with no check, and a doubt as before', async () => {
    const { host } = await sheet({ marks: { speed: { text: 'Changed by your fix', tone: 'changed' }, ac: { text: 'AC?', tone: 'doubt' } }, onAccept: vi.fn() });
    expect(markKeys(host).sort()).toEqual(['ac', 'speed']);
    const changed = block(host, 'statsp01');
    expect(within(changed).getByRole('img', { name: 'Changed by your fix' }).className).toBe('atlas-sb-field-mark__changed');
    expect(within(changed).queryByRole('button', { name: 'Mark as correct' })).toBeNull();
    expect(within(block(host, 'statac01')).getAllByRole('button', { name: 'Mark as correct' })).toHaveLength(1);
  });

  it('gives each block a crosshair that calls onFix with its value\'s key and starts no editing, and none without onFix', async () => {
    const onFix = vi.fn();
    const { host } = await sheet({ onFix });
    const buttons = within(host).getAllByRole('button', { name: 'Point on page' });
    expect(buttons.map((button) => button.getAttribute('data-fix'))).toEqual(expect.arrayContaining(['name', 'ac', 'speed', 'stats', 'saves']));
    expect(within(block(host, 'statsp01')).getAllByRole('button', { name: 'Point on page' })).toHaveLength(1);
    fireEvent.click(within(block(host, 'statsp01')).getByRole('button', { name: 'Point on page' }));
    expect(onFix).toHaveBeenCalledWith('speed');
    expect(host.querySelector('.atlas-sb-pane-editor, input')).toBeNull();
    const plain = await sheet({ onHover: vi.fn() });
    expect(within(plain.host).queryByRole('button', { name: 'Point on page' })).toBeNull();
  });
});
