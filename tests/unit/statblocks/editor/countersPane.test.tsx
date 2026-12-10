// @vitest-environment jsdom
import { act, cleanup, fireEvent, within } from '@testing-library/react';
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
    { key: 'slots', label: 'Spell slots', type: 'counters', counterRows: [{ name: '1st level', max: 2 }, { name: '2nd level', max: 1 }] },
    { key: 'charges', label: 'Charges', type: 'counters' },
  ],
  layout: {
    maxColumns: 1,
    blocks: [
      { id: 'title001', type: 'title', field: 'name', level: 1 }, { id: 'slots001', type: 'counters', field: 'slots' },
      { id: 'charge01', type: 'counters', field: 'charges' },
    ],
  },
};

const apps: App[] = [];
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  for (const app of apps.splice(0)) TemplateLibrary.release(app);
});

async function pane(values: Record<string, unknown>): Promise<PaneHarness> {
  vi.spyOn(TemplateLibrary.prototype, 'get').mockReturnValue({
    template: TEMPLATE, name: 'Counters', status: 'ok', builtIn: false, path: 'Templates/Counters.atlastemplate',
  });
  const harness = await renderPane({ frontmatter: { statblock: true, 'atlas-template': TEMPLATE.id, name: 'Elowen', ...values } });
  apps.push(harness.app);
  return harness;
}

const block = (harness: PaneHarness): HTMLElement => blockOf(harness.result.container, 'slots001');
const press = async (button: HTMLElement): Promise<void> => { await act(async () => { fireEvent.click(button); }); };
const configure = async (harness: PaneHarness, name: string): Promise<void> => {
  const cell = within(block(harness)).getByText(name).closest('.atlas-sb-counter');
  const button = cell?.querySelector<HTMLButtonElement>('.atlas-sb-counter__settings');
  if (!button) throw new Error(`Missing settings button for ${name}`);
  await press(button);
};

describe('Counters in the statblock pane', () => {
  it('removes a counter without confirmation on Ctrl-click', async () => {
    const harness = await pane({});
    await configure(harness, '1st level');
    const name = within(block(harness)).getByRole<HTMLInputElement>('textbox', { name: 'Name' });
    fireEvent.change(name, { target: { value: 'Draft' } });
    const remove = within(block(harness)).getByRole('button', { name: 'Remove 1st level' });
    await act(async () => {
      fireEvent.mouseDown(remove, { ctrlKey: true });
      fireEvent.click(remove, { ctrlKey: true });
    });
    expect(within(document.body).queryByRole('dialog')).toBeNull();
    expect(harness.writer.patches()).toEqual([{
      op: 'set', path: ['slots'], base: undefined,
      next: [{ name: '1st level', max: 0, used: 0, deleted: true }, { name: '2nd level', max: 1, used: 0, templateMax: 1 }],
    }]);
  });

  it('confirms counter removal, preserving a draft on cancel and discarding it on removal', async () => {
    const harness = await pane({});
    await configure(harness, '1st level');
    const name = within(block(harness)).getByRole<HTMLInputElement>('textbox', { name: 'Name' });
    fireEvent.change(name, { target: { value: 'Draft' } });
    let remove = within(block(harness)).getByRole('button', { name: 'Remove 1st level' });
    fireEvent.mouseDown(remove);
    await press(remove);
    let dialog = within(document.body).getByRole('dialog');
    expect(harness.writer.patches()).toEqual([]);
    await press(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(harness.writer.patches()).toEqual([]);
    expect(within(block(harness)).getByRole<HTMLInputElement>('textbox', { name: 'Name' }).value).toBe('Draft');
    remove = within(block(harness)).getByRole('button', { name: 'Remove 1st level' });
    fireEvent.mouseDown(remove);
    await press(remove);
    dialog = within(document.body).getByRole('dialog');
    await press(within(dialog).getByRole('button', { name: 'Remove' }));
    expect(harness.writer.patches()).toEqual([{
      op: 'set', path: ['slots'], base: undefined,
      next: [{ name: '1st level', max: 0, used: 0, deleted: true }, { name: '2nd level', max: 1, used: 0, templateMax: 1 }],
    }]);
  });

  it('keeps deletion accessible by keyboard and refuses a counter that changed during confirmation', async () => {
    const harness = await pane({});
    await configure(harness, '1st level');
    const remove = within(block(harness)).getByRole('button', { name: 'Remove 1st level' });
    await act(async () => { remove.focus(); });
    expect(within(block(harness)).getByRole('textbox', { name: 'Name' })).toBeTruthy();
    await press(remove);
    const dialog = within(document.body).getByRole('dialog');
    await act(async () => {
      harness.source.set('Bestiary/Marsh Warden.md', {
        statblock: true, 'atlas-template': TEMPLATE.id, name: 'Elowen',
        slots: [{ name: 'Different', max: 4, used: 0 }],
      });
    });
    await press(within(dialog).getByRole('button', { name: 'Remove' }));
    expect(harness.writer.patches()).toEqual([]);
    expect(harness.result.container.textContent).toContain('The counter changed before it could be removed.');
  });

  it('writes a pressed pip as one patch of the whole value, with the old value as its base', async () => {
    const slots = [{ name: '1st level', max: 3, used: 0, reset: 'long' }, { name: 'Ki', max: 2, used: 1, reset: 'short' }];
    const harness = await pane({ slots });
    const pips = within(block(harness)).getByRole('group', { name: '1st level' });
    await press(within(pips).getByRole('button', { name: '1st level 3 of 3' }));
    expect(harness.writer.patches()).toEqual([{
      op: 'set', path: ['slots'], base: slots, next: [{ ...slots[0], used: 1 }, slots[1]],
    }]);
  });

  it('gives a statblock showing its preset rows them as its own with its first change', async () => {
    const harness = await pane({});
    await press(within(block(harness)).getByRole('button', { name: '1st level 2 of 2' }));
    expect(harness.writer.patches()).toEqual([{
      op: 'set', path: ['slots'], base: undefined, next: [{ name: '1st level', max: 2, used: 1, templateMax: 2 }, { name: '2nd level', max: 1, used: 0, templateMax: 1 }],
    }]);
  });

  it('places the add counter control in the grid and replaces it while the inline editor is open', async () => {
    const harness = await pane({});
    const counters = block(harness);
    const headingButton = within(counters).getByRole<HTMLButtonElement>('button', { name: 'Spell slots' });
    expect(headingButton.classList.contains('atlas-sb-button--icon')).toBe(true);
    const cells = counters.querySelector('.atlas-sb-counters__cells');
    if (!cells) throw new Error('Missing counters grid');
    const grid = within(cells);
    await press(grid.getByRole('button', { name: 'Add a row, like Ki' }));
    expect(grid.queryByRole('button', { name: 'Add a row, like Ki' })).toBeNull();
    expect(headingButton.disabled).toBe(true);
    expect(grid.getByRole('group', { name: 'Add a row, like Ki' })).toBeTruthy();
  });

  it('makes a row the template gained after the note stored its own pressable, and writes it with the first press', async () => {
    const harness = await pane({ slots: [{ name: '1st level', max: 2, used: 2 }] });
    await press(within(block(harness)).getByRole('button', { name: '2nd level 1 of 1' }));
    expect(harness.writer.patches()).toEqual([{
      op: 'set', path: ['slots'], base: [{ name: '1st level', max: 2, used: 2 }],
      next: [{ name: '1st level', max: 2, used: 2, templateMax: 2 }, { name: '2nd level', max: 1, used: 1, templateMax: 1 }],
    }]);
  });

  it('shows a row that took its maximum from the template at the template\'s as it is now, and writes it only with the next change', async () => {
    const slots = [{ name: '1st level', max: 4, used: 3, templateMax: 4 }, { name: '2nd level', max: 1, used: 0, templateMax: 1 }];
    const harness = await pane({ slots });
    const pips = within(within(block(harness)).getByRole('group', { name: '1st level' })).getAllByRole('button');
    expect(pips.map((pip) => pip.getAttribute('aria-pressed'))).toEqual(['false', 'false']);
    expect(harness.writer.patches()).toEqual([]);
    await press(pips[0]!);
    expect(harness.writer.patches()).toEqual([{
      op: 'set', path: ['slots'], base: slots, next: [{ name: '1st level', max: 2, used: 1, templateMax: 2 }, slots[1]],
    }]);
  });

  it('shows a row the template renamed once, under the name the note gave it', async () => {
    const harness = await pane({ slots: [{ name: 'Level 1', max: 2, used: 1 }] });
    expect(within(block(harness)).getAllByRole('group').map((group) => group.getAttribute('aria-label'))).toEqual(['Level 1', '2nd level']);
  });

  it('steps a row of many uses with − and +', async () => {
    const harness = await pane({ slots: [{ name: 'Sorcery points', max: 10, used: 3 }] });
    const row = within(block(harness));
    await press(row.getByRole('button', { name: 'Decrease Sorcery points' }));
    expect(harness.writer.patches().at(-1)).toMatchObject({ next: [{ name: 'Sorcery points', max: 10, used: 4 }, { name: '2nd level', max: 1, used: 0 }] });
    await configure(harness, 'Sorcery points');
    expect(row.getByRole('spinbutton', { name: 'Maximum uses for Sorcery points' })).toBeTruthy();
  });

  it('focuses the name input when settings open, including when reopened', async () => {
    const harness = await pane({});
    const row = within(block(harness));
    await configure(harness, '1st level');
    expect(document.activeElement).toBe(row.getByRole('textbox', { name: 'Name' }));
    await configure(harness, '1st level');
    expect(row.queryByRole('spinbutton', { name: 'Maximum uses for 1st level' })).toBeNull();
    await configure(harness, '1st level');
    expect(document.activeElement).toBe(row.getByRole('textbox', { name: 'Name' }));
  });

  it('commits a changed maximum once when its input is left', async () => {
    const slots = [{ name: '1st level', max: 2, used: 1 }, { name: '2nd level', max: 1, used: 0 }];
    const harness = await pane({ slots });
    await configure(harness, '1st level');
    const max = within(block(harness)).getByRole('spinbutton', { name: 'Maximum uses for 1st level' });

    await act(async () => {
      fireEvent.change(max, { target: { value: '4' } });
      expect(harness.writer.patches()).toEqual([]);
      fireEvent.blur(max);
    });

    expect(harness.writer.patches()).toEqual([{
      op: 'set', path: ['slots'], base: slots,
      next: [{ name: '1st level', max: 4, used: 1 }, { name: '2nd level', max: 1, used: 0, templateMax: 1 }],
    }]);
    expect(within(block(harness)).queryByRole('spinbutton', { name: 'Maximum uses for 1st level' })).toBeNull();
  });

  it('edits the name and maximum together without closing between the inputs', async () => {
      const slots = [{ name: '1st level', max: 2, used: 1, reset: 'long', colour: 'red' }];
      const harness = await pane({ slots });
      await configure(harness, '1st level');
      const row = within(block(harness));
      const max = row.getByRole<HTMLInputElement>('spinbutton', { name: 'Maximum uses for 1st level' });
      const name = row.getByRole<HTMLInputElement>('textbox', { name: 'Name' });
      fireEvent.change(max, { target: { value: '4' } });
      await act(async () => { name.focus(); });
      expect(row.getByRole('spinbutton', { name: 'Maximum uses for 1st level' })).toBeTruthy();
      expect(harness.writer.patches()).toEqual([]);
      fireEvent.change(name, { target: { value: 'Focus' } });
      await act(async () => { fireEvent.keyDown(name, { key: 'Enter' }); });
      expect(harness.writer.patches()).toEqual([{
        op: 'set', path: ['slots'], base: slots,
        next: [{ name: 'Focus', max: 4, used: 1, reset: 'long', colour: 'red' }, { name: '2nd level', max: 1, used: 0, templateMax: 1 }],
      }]);
  });

  it('cancels a name change with Escape and reports an empty name on leaving', async () => {
      const harness = await pane({});
      const row = within(block(harness));
      await configure(harness, '1st level');
      let name = row.getByRole<HTMLInputElement>('textbox', { name: 'Name' });
      await act(async () => { name.focus(); });
      fireEvent.change(name, { target: { value: 'Focus' } });
      fireEvent.keyDown(name, { key: 'Escape' });
      expect(harness.writer.patches()).toEqual([]);
      expect(row.queryByRole('textbox', { name: 'Name' })).toBeNull();
      await configure(harness, '1st level');
      name = row.getByRole<HTMLInputElement>('textbox', { name: 'Name' });
      await act(async () => { name.focus(); });
      fireEvent.change(name, { target: { value: ' ' } });
      fireEvent.blur(name);
      expect(row.getByRole('alert').textContent).toBe('Value cannot be empty');
      expect(harness.writer.patches()).toEqual([]);
  });

  it('closes the maximum input when it is left unchanged or invalid', async () => {
    const harness = await pane({});
    const row = within(block(harness));
    await configure(harness, '1st level');
    fireEvent.blur(row.getByRole('spinbutton', { name: 'Maximum uses for 1st level' }));
    expect(row.queryByRole('spinbutton', { name: 'Maximum uses for 1st level' })).toBeNull();

    await configure(harness, '1st level');
    const max = row.getByRole('spinbutton', { name: 'Maximum uses for 1st level' });
    fireEvent.change(max, { target: { value: '0' } });
    fireEvent.blur(max);
    expect(row.queryByRole('spinbutton', { name: 'Maximum uses for 1st level' })).toBeNull();
    expect(row.getByRole('alert').textContent).toBe('Enter a whole number of at least 1.');
    expect(harness.writer.patches()).toEqual([]);
    await configure(harness, '1st level');
    expect(row.queryByRole('alert')).toBeNull();
  });

  it('discards an uncommitted maximum when Escape is pressed', async () => {
    const harness = await pane({});
    await configure(harness, '1st level');
    const max = within(block(harness)).getByRole('spinbutton', { name: 'Maximum uses for 1st level' });

    await act(async () => {
      fireEvent.focus(max);
      fireEvent.change(max, { target: { value: '4' } });
      fireEvent.keyDown(max, { key: 'Escape' });
    });

    expect(harness.writer.patches()).toEqual([]);
    expect(within(block(harness)).queryByRole('spinbutton', { name: 'Maximum uses for 1st level' })).toBeNull();
    expect(within(block(harness)).getByRole('button', { name: '1st level 2 of 2' })).toBeTruthy();
  });

  it('closes and commits when the settings button is clicked again', async () => {
    const harness = await pane({});
    await configure(harness, '1st level');
    const cell = within(block(harness)).getByText('1st level').closest('.atlas-sb-counter');
    const button = cell?.querySelector<HTMLButtonElement>('.atlas-sb-counter__settings');
    if (!button) throw new Error('Missing settings button');
    const max = within(block(harness)).getByRole('spinbutton', { name: 'Maximum uses for 1st level' });
    fireEvent.change(max, { target: { value: '4' } });
    fireEvent.mouseDown(button);
    await press(button);
    expect(within(block(harness)).queryByRole('spinbutton', { name: 'Maximum uses for 1st level' })).toBeNull();
    expect(harness.writer.patches()).toHaveLength(1);
  });

  it('counts each of three quick presses of − while the note does not hold the first yet', async () => {
    const harness = await pane({ slots: [{ name: 'Sorcery points', max: 10, used: 3 }] });
    const decrease = within(block(harness)).getByRole('button', { name: 'Decrease Sorcery points' });
    for (let count = 0; count < 3; count++) await press(decrease);
    expect(harness.writer.patches().map((patch) => patch.op === 'set' && (patch.next as Array<{ used: number }>)[0]?.used)).toEqual([4, 5, 6]);
  });

  it('gives a use back with a second press on the same pip before the note holds the first', async () => {
    const slots = [{ name: '1st level', max: 3, used: 0 }];
    const harness = await pane({ slots });
    const pip = within(within(block(harness)).getByRole('group', { name: '1st level' })).getByRole('button', { name: '1st level 3 of 3' });
    await press(pip);
    await press(pip);
    const firstRowUsed = (value: unknown): number | undefined => (value as Array<{ used: number }> | undefined)?.[0]?.used;
    expect(harness.writer.patches().map((patch) => patch.op === 'set' && [firstRowUsed(patch.base), firstRowUsed(patch.next)])).toEqual([[0, 1], [1, 0]]);
  });

});
