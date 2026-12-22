// @vitest-environment jsdom
import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CampaignFiles } from '../../src/app/campaigns/CampaignFiles';
import { CAMPAIGNS_FOLDER } from '../../src/app/campaigns/campaignPaths';
import { addToInventory } from '../../src/app/campaigns/inventory/campaignInventories';
import { CampaignBooks } from '../../src/app/campaigns/players/CampaignBooks';
import { CampaignPlayers } from '../../src/app/campaigns/players/CampaignPlayers';
import { PARTY_BOOK } from '../../src/app/online/gm/book/partyMoves';
import { CampaignInventories } from '../../src/app/react/components/dashboard/CampaignInventories';
import { AssetService, type TokenAsset } from '../../src/app/services/AssetService';
import { createInMemoryApp } from '../mocks/inMemoryVault';

const file = (value: unknown): string => JSON.stringify(value);
const player = (characters: string[]): object => ({ name: 'Ana', code: '111111', characters });
let vault: ReturnType<typeof createInMemoryApp>;

async function open(players: Record<string, object>): Promise<void> {
  vault = createInMemoryApp({
    files: {
      [`${CAMPAIGNS_FOLDER}/Thaw/campaign.json`]: file({ format: 1, id: 'c1', name: 'Thaw', createdAt: 1 }),
      [`${CAMPAIGNS_FOLDER}/Thaw/players.json`]: file({ format: 1, campaignId: 'c1', players }),
    },
  });
  vi.spyOn(AssetService.getInstance(vault.app), 'loadedTokenAssets').mockReturnValue([{ id: 'mira', name: 'Mira', type: 'token', imagePath: 'mira.webp', collection: 'Default', createdAt: 1, modifiedAt: 1 } as TokenAsset]);
  await CampaignFiles.open(vault.app).load();
  await CampaignPlayers.open(vault.app).whenLoaded();
  await CampaignBooks.open(vault.app).whenLoaded();
}

describe('the inventories on a campaign\'s page', () => {
  beforeEach(() => vi.stubGlobal('ResizeObserver', class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  }));

  afterEach(() => {
    cleanup();
    CampaignBooks.release(vault.app);
    CampaignPlayers.release(vault.app);
    CampaignFiles.release(vault.app);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('show what the party was given as soon as the campaign has a player, with or without a character', async () => {
    await open({ anaanaanaanaanaanaan: player([]) });
    addToInventory(vault.app, { campaignId: 'c1', key: PARTY_BOOK }, { id: 'draw', notePath: '', name: 'Banner', source: [], properties: [] });
    render(<CampaignInventories app={vault.app} campaignId="c1" />);
    expect(screen.getByRole('button', { name: 'Banner' })).toBeTruthy();
    expect(screen.getByText('Party')).toBeTruthy();
    expect(screen.queryByRole('combobox', { name: 'Whose inventory' })).toBeNull();
  });

  it('offer the choice of whose where a player has a character, and are not there without players', async () => {
    await open({ anaanaanaanaanaanaan: player(['mira']) });
    const page = render(<CampaignInventories app={vault.app} campaignId="c1" />);
    expect(screen.getByRole('combobox', { name: 'Whose inventory' }).textContent).toContain('Party');
    page.rerender(<CampaignInventories app={vault.app} campaignId="none" />);
    expect(page.container.childElementCount).toBe(0);
  });
});
