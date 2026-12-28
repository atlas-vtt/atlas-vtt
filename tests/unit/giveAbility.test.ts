// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const world = vi.hoisted(() => ({ statblockPath: 'Characters/Mira.md' as string | undefined, given: [] as string[] }));
vi.mock('../../src/app/campaigns/inventory/inventoryOwners', () => ({
  campaignsWithPlayers: () => [{ id: 'saga', name: 'Saga', owners: [{ campaignId: 'saga', campaignName: 'Saga', characterId: 'mira', characterName: 'Mira', playerId: 'ana', playerName: 'Ana' }] }],
}));
vi.mock('../../src/app/campaigns/inventory/campaignInventories', () => ({ onOwnersChange: () => () => undefined }));
vi.mock('../../src/app/services/AssetService', () => ({
  AssetService: { getInstance: () => ({ loadedTokenAssets: () => [{ id: 'mira', name: 'Mira', statblockPath: world.statblockPath }] }) },
}));
vi.mock('../../src/app/statblocks/library/TemplateLibrary', () => {
  const list = (id: string, field: string) => ({ id, type: 'entries', field });
  const template = {
    fields: [{ key: 'feats', label: 'Feats', type: 'entries', entry: { textKey: 'text', counters: true } }, { key: 'boons', label: 'Boons', type: 'entries' }],
    layout: { maxColumns: 1, blocks: [list('a', 'feats'), list('b', 'boons')] },
    recovery: [{ id: 'sr', name: 'Short rest', rules: [] }],
  };
  return { TemplateLibrary: { forApp: () => ({ get: (id: string) => (id === 'hero' ? { template } : null), subscribe: () => () => undefined }) } };
});
vi.mock('../../src/app/ui/notice', () => ({ showNotice: (text: string) => { world.given.push(text); } }));

import { AbilityGiveButton } from '../../src/app/react/components/abilities/AbilityGiveButton';
import { NoteFieldWriter } from '../../src/app/statblocks/notes/NoteFieldWriter';
import { noteHarness, type NoteHarness } from './statblocks/notes/noteHarness';

const MIRA = 'Characters/Mira.md';
const LUCKY = 'Feats/Lucky.md';

describe('giving a character an ability kept as a note', () => {
  let vault: NoteHarness;

  beforeEach(() => {
    vi.stubGlobal('PointerEvent', MouseEvent);
    vi.stubGlobal('ResizeObserver', class { observe(): void {} unobserve(): void {} disconnect(): void {} });
    world.statblockPath = MIRA;
    world.given = [];
    vault = noteHarness({
      [MIRA]: '---\natlas-template: hero\nfeats:\n  - name: Tough\n    text: Hard to kill.\n---\n\nHer story.\n',
      [LUCKY]: '---\nuses: 3\nresets: short rest\n---\n\nReroll one die. %% from the lich %%\n\n```statblock\nlich: yes\n```\n',
    });
  });

  afterEach(() => {
    NoteFieldWriter.release(vault.app);
    cleanup();
    vi.unstubAllGlobals();
  });

  async function openMenu(): Promise<void> {
    render(React.createElement(AbilityGiveButton, { app: vault.app, notePath: LUCKY }));
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Give to a character' }), { button: 0, ctrlKey: false });
    await screen.findByRole('menuitem', { name: /Mira/ });
  }

  it('writes it to the end of the list the GM chose, without what the GM wrote for themselves', async () => {
    await openMenu();
    fireEvent.keyDown(screen.getByRole('menuitem', { name: /Mira/ }), { key: 'ArrowRight' });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Feats' }));
    await act(() => vi.waitFor(() => expect(world.given).toEqual(['Lucky given to Mira'])));
    expect(vault.files.get(MIRA)).toBe([
      '---', 'atlas-template: hero', 'feats:', '  - name: Tough', '    text: Hard to kill.', '  - name: Lucky', '    text: Reroll one die.',
      '    counter:', '      max: 3', '      used: 0', '      reset: sr', '---', '', 'Her story.', '',
    ].join('\n'));
  });

  it('offers nothing for a character whose statblock Atlas does not write', async () => {
    world.statblockPath = undefined;
    await openMenu();
    expect(screen.getByRole('menuitem', { name: /Mira/ }).getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByText('No ability list')).toBeTruthy();
  });
});
