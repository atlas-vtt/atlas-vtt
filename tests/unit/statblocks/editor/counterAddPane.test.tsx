// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import { TemplateLibrary } from '../../../../src/app/statblocks/library/TemplateLibrary';
import { TEMPLATE_FORMAT, type StatblockTemplate } from '../../../../src/app/statblocks/model/templateTypes';
import { blockOf, renderPane, type PaneHarness } from './paneKit';

vi.mock('../../../../src/app/services/AssetService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../../src/app/services/AssetService')>();
  const assets = {
    getCollections: async () => [{ id: 'campaign', name: 'Campaign' }],
    getAssets: async () => [],
    getDefaultCollectionId: () => 'campaign',
    loadedTokenAssets: () => [],
    getCollectionSettings: () => ({ conditions: [] }),
  };
  return { ...actual, AssetService: { getInstance: () => assets } };
});

const TEMPLATE: StatblockTemplate = {
  format: TEMPLATE_FORMAT,
  version: 1,
  id: 'counters-k7m2qa',
  fields: [
    { key: 'name', label: 'Name', type: 'text' },
    { key: 'charges', label: 'Charges', type: 'counters' },
  ],
  layout: {
    maxColumns: 1,
    blocks: [{ id: 'counter1', type: 'counters', field: 'charges' }],
  },
};

const apps: App[] = [];
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  for (const app of apps.splice(0)) TemplateLibrary.release(app);
});

async function pane(values: Record<string, unknown> = {}): Promise<PaneHarness> {
  vi.spyOn(TemplateLibrary.prototype, 'get').mockReturnValue({
    template: TEMPLATE, name: 'Counters', status: 'ok', builtIn: false, path: 'Templates/Counters.atlastemplate',
  });
  const harness = await renderPane({ frontmatter: { statblock: true, 'atlas-template': TEMPLATE.id, name: 'Marsh Warden', ...values } });
  apps.push(harness.app);
  return harness;
}

describe('adding a counter in the statblock pane', () => {
  it('keeps the heading button and opens the editor inside the grid', async () => {
    const { result } = await pane({ charges: [{ name: 'Ki', max: 2, used: 0 }] });
    const block = blockOf(result.container, 'counter1');
    const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Charges' });
    fireEvent.click(button);
    const input = screen.getByRole('textbox', { name: 'Counter name' });
    const grid = block.querySelector('.atlas-sb-counters__cells');
    expect(grid?.contains(input)).toBe(true);
    expect(grid?.contains(button)).toBe(false);
    expect(button.disabled).toBe(true);
    fireEvent.keyDown(input, { key: 'Escape' });
  });

  it('adds the first counter to an empty field', async () => {
    const { writer } = await pane();
    fireEvent.click(screen.getByRole('button', { name: 'Add a row, like Ki' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Counter name' }), { target: { value: 'Luck' } });
    expect(screen.getByRole<HTMLInputElement>('spinbutton', { name: 'Max' }).value).toBe('1');
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Save' })); });
    expect(writer.patches()).toEqual([{ op: 'set', path: ['charges'], base: undefined, next: [{ name: 'Luck', max: 1, used: 0 }] }]);
  });

  it('keeps existing counters visible and does not save when cancelled', async () => {
    const { writer } = await pane({ charges: [{ name: 'Ki', max: 2, used: 1 }] });
    fireEvent.click(screen.getByRole('button', { name: 'Add a row, like Ki' }));
    expect(screen.getByText('Ki')).toBeTruthy();
    const input = screen.getByRole('textbox', { name: 'Counter name' });
    fireEvent.change(input, { target: { value: 'Luck' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(writer.patches()).toEqual([]);
  });

  it('appends a counter without changing existing counters', async () => {
    const existing = [{ name: 'Ki', max: 2, used: 1, colour: 'red' }];
    const { writer } = await pane({ charges: existing });
    fireEvent.click(screen.getByRole('button', { name: 'Add a row, like Ki' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Counter name' }), { target: { value: 'Luck' } });
    const max = screen.getByRole('spinbutton', { name: 'Max' });
    fireEvent.change(max, { target: { value: '3' } });
    await act(async () => { fireEvent.keyDown(max, { key: 'Enter' }); });
    expect(writer.patches()).toEqual([{
      op: 'set', path: ['charges'], base: existing,
      next: [...existing, { name: 'Luck', max: 3, used: 0 }],
    }]);
  });

  it('does not save an invalid maximum', async () => {
    const { writer } = await pane();
    fireEvent.click(screen.getByRole('button', { name: 'Add a row, like Ki' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Counter name' }), { target: { value: 'Luck' } });
    const max = screen.getByRole('spinbutton', { name: 'Max' });
    fireEvent.change(max, { target: { value: '0' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Save' })); });
    expect(max.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByRole('alert').textContent).toBe('Enter a whole number of at least 1.');
    expect(writer.patches()).toEqual([]);
  });

  it('saves on leaving the editor and builds the next addition on that write', async () => {
    const { writer } = await pane();
    fireEvent.click(screen.getByRole('button', { name: 'Add a row, like Ki' }));
    const first = screen.getByRole('textbox', { name: 'Counter name' });
    fireEvent.change(first, { target: { value: 'Luck' } });
    await act(async () => { fireEvent.blur(first, { relatedTarget: document.body }); });
    fireEvent.click(screen.getByRole('button', { name: 'Add a row, like Ki' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Counter name' }), { target: { value: 'Ki' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Save' })); });
    const firstRow = { name: 'Luck', max: 1, used: 0 };
    expect(writer.patches()).toEqual([
      { op: 'set', path: ['charges'], base: undefined, next: [firstRow] },
      { op: 'set', path: ['charges'], base: [firstRow], next: [firstRow, { name: 'Ki', max: 1, used: 0 }] },
    ]);
  });

  it('does not offer to add over a malformed counters value', async () => {
    await pane({ charges: 'invalid' });
    expect(screen.queryByRole('button', { name: 'Add a row, like Ki' })).toBeNull();
  });
});
