// @vitest-environment jsdom
import { act, fireEvent } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { MotionGlobalConfig } from 'framer-motion';
import type { App } from 'obsidian';
import { createAtlasApi } from '../../../src/app/api/atlasApi';
import type { StatblockSheetProps } from '../../../src/app/api/apiTypes';
import { releaseStatblockSheets } from '../../../src/app/api/statblockSheet';
import { serializeTemplate } from '../../../src/app/statblocks/format/templateFormat';
import { TemplateLibrary } from '../../../src/app/statblocks/library/TemplateLibrary';
import { TEMPLATE_FORMAT, type StatblockTemplate } from '../../../src/app/statblocks/model/templateTypes';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

vi.mock('../../../src/app/services/AssetService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../src/app/services/AssetService')>();
  const assets = {
    initialize: async () => undefined, getCollections: async () => [], getAssets: async () => [], getTokenAssets: async () => [],
    findTokenAssetByImagePath: () => null, loadedTokenAssets: () => [], onReconciled: () => () => undefined,
    getDefaultCollectionId: () => null, getCollectionSettings: () => ({ conditions: [] }),
  };
  return { ...actual, AssetService: { getInstance: () => assets } };
});

beforeAll(() => { MotionGlobalConfig.skipAnimations = true; });
afterAll(() => { MotionGlobalConfig.skipAnimations = false; });

const TEMPLATE: StatblockTemplate = {
  format: TEMPLATE_FORMAT, version: 1, id: 'scored-q4w8e2',
  fields: [
    { key: 'name', label: 'Name', type: 'text' },
    { key: 'stats', label: 'Abilities', type: 'scores', addRows: false, addColumns: false, slots: ['Str', 'Dex', 'Con'] },
    { key: 'saves', label: 'Saves', type: 'pairs' },
    { key: 'traits', label: 'Traits', type: 'entries' },
  ],
  layout: { maxColumns: 1, blocks: [
    { id: 'title001', type: 'title', field: 'name', level: 1 },
    { id: 'scores01', type: 'scores', field: 'stats', orientation: 'table', columns: [
      { label: 'Mod', formula: 'floor((value - 10) / 2)', display: 'signed' },
      { label: 'Save', field: 'saves', formula: 'floor((value - 10) / 2)', display: 'signed' },
    ] },
    { id: 'traits01', type: 'entries', field: 'traits' },
  ] },
};
const VALUES = { name: 'Marsh Warden', stats: [16, 12, 14], saves: { dex: 3 }, traits: [{ name: 'Still', desc: 'It waits.' }, { name: 'Swift', desc: 'It runs.' }] };

const apps: App[] = [];
const hosts: HTMLElement[] = [];
afterEach(() => {
  releaseStatblockSheets();
  for (const host of hosts.splice(0)) host.remove();
  for (const app of apps.splice(0)) TemplateLibrary.release(app);
  vi.restoreAllMocks();
});

async function sheet(props: Partial<StatblockSheetProps>): Promise<HTMLElement> {
  const { app } = createInMemoryApp();
  apps.push(app);
  const host = document.body.createDiv();
  hosts.push(host);
  act(() => { createAtlasApi(app, () => app, '1.0.0').statblocks.sheet(host, { template: JSON.parse(serializeTemplate(TEMPLATE)) as unknown, values: VALUES, onChange: vi.fn(), ...props }); });
  await act(async () => { await Promise.resolve(); });
  return host;
}

/** The number worked out or written beside the score of `line`: 0 its modifier, 1 its save. */
const beside = (host: HTMLElement, line: number, at: number): HTMLElement => host.querySelectorAll<HTMLElement>('[data-block-id="scores01"] tbody tr')[line]!.querySelectorAll<HTMLElement>('.atlas-sb-score-column')[at]!;

async function typeIn(cell: HTMLElement, text: string, key = 'Enter'): Promise<void> {
  fireEvent.click(cell.querySelector('.atlas-sb-beside-cell') ?? cell);
  const input = cell.querySelector('textarea');
  if (!input) throw new Error('Nothing is typed in there.');
  fireEvent.change(input, { target: { value: text } });
  fireEvent.keyDown(input, { key });
  await act(async () => { await Promise.resolve(); });
}

describe("a plugin's sheet with numbers beside its scores", () => {
  it('takes a save typed in its cell, for its own score alone', async () => {
    const onChange = vi.fn();
    const host = await sheet({ onChange });
    expect(beside(host, 1, 1).textContent).toBe('+3');
    await typeIn(beside(host, 1, 1), '5');
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0]?.[0]).toMatchObject({ saves: { dex: 5 }, stats: [16, 12, 14] });
    expect(beside(host, 1, 1).textContent).toBe('+5');
  });

  it('works an emptied save out again from its score', async () => {
    const onChange = vi.fn();
    const host = await sheet({ onChange });
    await typeIn(beside(host, 1, 1), '');
    expect(onChange.mock.calls[0]?.[0].saves ?? {}).not.toHaveProperty('dex');
    expect(beside(host, 1, 1).textContent).toBe('+1');
  });

  it('writes nothing of what Escape puts away, nor in a number that is only worked out', async () => {
    const onChange = vi.fn();
    const host = await sheet({ onChange });
    await typeIn(beside(host, 1, 1), '9', 'Escape');
    expect([onChange.mock.calls.length, beside(host, 1, 1).textContent]).toEqual([0, '+3']);
    fireEvent.click(beside(host, 0, 0));
    expect(beside(host, 0, 0).querySelector('textarea')).toBeNull();
  });

  it('tells onHover the entry of a list under the pointer by its place', async () => {
    const onHover = vi.fn();
    const host = await sheet({ onHover });
    const [, swift] = host.querySelectorAll('[data-item-index]');
    if (!swift) throw new Error('The list shows no entries.');
    fireEvent.pointerOver(swift);
    expect(onHover.mock.calls).toEqual([['traits.1']]);
  });
});
