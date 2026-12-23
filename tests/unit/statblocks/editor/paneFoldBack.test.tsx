// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import { TemplateLibrary } from '../../../../src/app/statblocks/library/TemplateLibrary';
import { blockOf, NOTE_PATH, renderPane, type PaneHarness } from './paneKit';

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

const apps: App[] = [];
afterEach(() => {
  cleanup();
  for (const app of apps.splice(0)) TemplateLibrary.release(app);
});

const CULTIST = { statblock: true, 'atlas-template': 'builtin:5e-2024-monster', name: 'Bog Cultist' };

async function pane(): Promise<PaneHarness> {
  const harness = await renderPane({ frontmatter: CULTIST });
  apps.push(harness.app);
  return harness;
}

const drawn = (harness: PaneHarness, id: string): boolean => harness.result.container.querySelector(`[data-block-id="${id}"]`) !== null;
const foldBack = (harness: PaneHarness, id: string): HTMLElement | null =>
  within(blockOf(harness.result.container, id)).queryByRole('button', { name: 'Fold Spellcasting' });

/** A section opened from its chip folds back into it while it is still empty (#991). */
describe('folding an empty section back into its chip', () => {
  it('folds an opened Spellcasting back into its chip and puts focus on the chip', async () => {
    const harness = await pane();
    fireEvent.click(screen.getByRole('button', { name: 'Spellcasting' }));
    expect(drawn(harness, 'b5spell0')).toBe(true);

    await act(async () => { fireEvent.click(foldBack(harness, 'b5spell0')!); });

    expect(drawn(harness, 'b5spell0')).toBe(false);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Spellcasting' }));
  });

  it('offers no fold while the section holds a value', async () => {
    const harness = await pane();
    fireEvent.click(screen.getByRole('button', { name: 'Spellcasting' }));
    act(() => harness.source.set(NOTE_PATH, { ...CULTIST, spells: ['Cantrips: light'] }));
    expect(foldBack(harness, 'b5spell0')).toBeNull();
  });

  it('never offers to fold Actions, the main list of abilities', async () => {
    const harness = await pane();
    expect(within(blockOf(harness.result.container, 'b5actio0')).queryByRole('button', { name: /^Fold / })).toBeNull();
  });
});
