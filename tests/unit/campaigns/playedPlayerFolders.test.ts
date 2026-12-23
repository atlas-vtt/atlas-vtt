import { describe, expect, it, vi } from 'vitest';
import { App, TFile, TFolder, type Plugin } from 'obsidian';
import { CampaignPlay } from '../../../src/app/campaigns/campaignPlay';
import { CampaignService } from '../../../src/app/campaigns/CampaignService';
import { followPlayerFolders, playedPlayerFolders } from '../../../src/app/campaigns/playedPlayerFolders';
import { memoryCampaigns } from '../../mocks/memoryCampaigns';

const setUp = (): { app: App; play: CampaignPlay; storage: ReturnType<typeof memoryCampaigns>; campaigns: CampaignService } => {
  const app = new App();
  Object.assign(app, { loadLocalStorage: () => null, saveLocalStorage: () => undefined });
  const storage = memoryCampaigns([{ id: 'c-1', name: 'Olms', createdAt: 1, playerFolders: ['Olms/Rules'] }, { id: 'c-2', name: 'Wild', createdAt: 2 }]);
  return { app, storage, play: CampaignPlay.forApp(app), campaigns: new CampaignService(storage) };
};

describe('the folders open to players now', () => {
  it('are the played campaign\'s alone, and none while none is played', () => {
    const { app, play, storage, campaigns } = setUp();
    const folders = playedPlayerFolders(app, () => play, () => storage);
    const heard = vi.fn();
    const stop = folders.onChange(heard);
    expect(folders.now()).toEqual([]);
    play.play('c-1');
    expect(folders.now()).toEqual(['Olms/Rules']);
    campaigns.update('c-1', { playerFolders: ['Spells'] });
    expect(folders.now()).toEqual(['Spells']);
    campaigns.update('c-1', { playerFolders: [] });
    expect(storage.entries()[0]).not.toHaveProperty('playerFolders');
    expect(heard).toHaveBeenCalledTimes(3);
    play.play('c-2');
    expect(folders.now()).toEqual([]);
    stop();
  });

  it('follow a folder the GM renames or moves, in every campaign that opens it', () => {
    const { app, storage, campaigns } = setUp();
    let renamed: (file: TFile | TFolder, from: string) => void = () => undefined;
    app.vault = { on: (_name: string, listener: typeof renamed) => { renamed = listener; } } as unknown as App['vault'];
    followPlayerFolders({ app, registerEvent: () => undefined } as unknown as Plugin, () => storage);
    renamed(new TFolder('Party'), 'Olms');
    expect(campaigns.get('c-1')?.playerFolders).toEqual(['Party/Rules']);
    renamed(new TFile('GM/Rules'), 'Party/Rules');
    expect(campaigns.get('c-1')?.playerFolders).toEqual(['Party/Rules']);
    expect(campaigns.get('c-2')?.playerFolders).toBeUndefined();
  });
});
