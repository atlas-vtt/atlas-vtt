// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AbilityReceivers } from '../../src/app/characters/abilities/AbilityReceivers';
import * as owners from '../../src/app/campaigns/inventory/inventoryOwners';
import { AssetService } from '../../src/app/services/AssetService';
import { TFile } from '../mocks/obsidian';
import { noteHarness } from './statblocks/notes/noteHarness';

vi.mock('../../src/app/campaigns/inventory/campaignInventories', () => ({ onOwnersChange: () => () => undefined }));

/** Whom an ability can be given to is read again when a note of one of them changes, and not with every note of the vault. */
describe('the characters abilities are given to', () => {
  afterEach(() => void vi.restoreAllMocks());

  it('are read again for a note that is one\'s statblock, also where it is none Atlas writes yet', () => {
    const { app, cacheEvents } = noteHarness({ 'Mira.md': '---\nname: Mira\n---\n', 'Diary.md': 'Dear diary' });
    const owner = (characterId: string): object => ({ campaignId: 'c', characterId, characterName: characterId, playerName: 'Ana' });
    const read = vi.spyOn(owners, 'campaignsWithPlayers').mockReturnValue([{ name: 'Saltmarsh', owners: [owner('mira'), owner('nobody')] }] as never);
    vi.spyOn(AssetService, 'getInstance').mockReturnValue({ loadedTokenAssets: () => [{ id: 'mira', statblockPath: 'Mira.md' }, { id: 'nobody' }] } as never);
    const stop = AbilityReceivers.forApp(app).subscribe(() => undefined);
    expect(read).toHaveBeenCalledTimes(1);
    cacheEvents.trigger('changed', new TFile('Diary.md'), '', {});
    expect(read).toHaveBeenCalledTimes(1);
    cacheEvents.trigger('changed', new TFile('Mira.md'), '', {});
    expect(read).toHaveBeenCalledTimes(2);
    stop();
  });
});
