// @vitest-environment jsdom
import React, { useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TagPicker } from '../../src/app/packages/components/asset-manager/token-creator/TagPicker';

afterEach(cleanup);

function Picker({ available = [], chosen: initial = [], create = async (tag: string) => tag }: {
  available?: string[];
  chosen?: string[];
  create?: (tag: string) => Promise<string>;
}) {
  const [selected, setSelected] = useState<string[]>(initial);
  return <TagPicker available={available} selected={selected} onCreate={create}
    onToggle={(tag) => setSelected((prev) => prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag])} />;
}

/** Opens the tags and types `name` into their search. */
async function search(name: string): Promise<HTMLElement> {
  fireEvent.keyDown(screen.getByRole('button', { name: 'Add tags' }), { key: 'Enter' });
  const input = await screen.findByRole('combobox', { name: 'Search or create tags' });
  fireEvent.change(input, { target: { value: name } });
  return input;
}
const chosen = (): string[] => [...document.querySelectorAll('.atlas-token-creator__chip')].map((chip) => chip.textContent);

describe('creator tag picker', () => {
  it('creates the first tag with Enter, trims its name, and lets it be removed', async () => {
    const create = vi.fn(async (tag: string) => tag);
    render(<Picker create={create} />);
    fireEvent.keyDown(await search('  Forest  '), { key: 'Enter' });
    await waitFor(() => expect(chosen()).toEqual(['Forest']));
    expect(create).toHaveBeenCalledExactlyOnceWith('Forest');
    fireEvent.click(document.querySelector('.atlas-token-creator__chip')!);
    expect(chosen()).toEqual([]);
  });

  it('selects an existing tag by name without creating a case-insensitive duplicate', async () => {
    const create = vi.fn();
    render(<Picker available={['Forest']} create={create} />);
    fireEvent.keyDown(await search(' forest '), { key: 'Enter' });
    expect(chosen()).toEqual(['Forest']);
    expect(screen.getByRole('option', { name: 'Forest' }).getAttribute('aria-selected')).toBe('true');
    expect(create).not.toHaveBeenCalled();
  });

  it('takes the tag typed in full, not a chosen one above it that contains the name', async () => {
    render(<Picker available={['Dark Forest', 'Forest']} chosen={['Dark Forest']} />);
    fireEvent.keyDown(await search('Forest'), { key: 'Enter' });
    expect(chosen()).toEqual(['Dark Forest', 'Forest']);
  });

  it('keeps what is typed while a tag is being saved', async () => {
    let resolve!: (name: string) => void;
    render(<Picker create={() => new Promise<string>((done) => { resolve = done; })} />);
    const input = await search('Forest');
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.change(input, { target: { value: 'Swamp' } });
    await act(async () => resolve('Forest'));
    expect((input as HTMLInputElement).value).toBe('Swamp');
    expect(chosen()).toEqual(['Forest']);
  });

  it('stays closed after a time it could take nothing', async () => {
    const picker = (disabled: boolean): React.JSX.Element => <TagPicker available={['Forest']} selected={[]} onCreate={vi.fn()} onToggle={vi.fn()} disabled={disabled} />;
    const { rerender } = render(picker(false));
    await search('');
    rerender(picker(true));
    rerender(picker(false));
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  it('keeps failed tag creation unselected and allows a retry', async () => {
    const create = vi.fn().mockRejectedValueOnce(new Error('Disk full')).mockResolvedValue('Forest');
    render(<Picker create={create} />);
    const input = await search('Forest');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(chosen()).toEqual([]);
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(chosen()).toEqual(['Forest']));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('ignores blank names and repeated Enter while a tag is being saved', async () => {
    let resolve!: (name: string) => void;
    const create = vi.fn(() => new Promise<string>((done) => { resolve = done; }));
    render(<Picker create={create} />);
    const input = await search('   ');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(create).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: 'Forest' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(create).toHaveBeenCalledTimes(1);
    expect(chosen()).toEqual([]);
    await act(async () => resolve('Forest'));
    expect(chosen()).toEqual(['Forest']);
  });
});
