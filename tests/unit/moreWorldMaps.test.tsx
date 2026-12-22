// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import type { Campaign } from '../../src/app/campaigns/campaignTypes';
import type { CampaignService } from '../../src/app/campaigns/CampaignService';
import { MoreWorldMaps } from '../../src/app/react/components/dashboard/MoreWorldMaps';
import type { WorldMapChoice } from '../../src/app/react/components/dashboard/libraryPictures';
import { WorldMapCard } from '../../src/app/react/components/dashboard/WorldMapCard';

afterEach(cleanup);

const choice = (id: string, name: string): WorldMapChoice => ({ id, name, kind: 'scene', thumbnailUrl: null });
const CHOICES = [choice('land', 'The land'), choice('sea', 'The sea'), choice('sky', 'The sky')];

it('moves, removes and adds the further world maps, and opens one for its pins', () => {
  const onOrder = vi.fn();
  const onOpen = vi.fn();
  render(<MoreWorldMaps order={['land', 'sea', 'gone']} firstAbove choices={CHOICES} disabled={false} onOrder={onOrder} onOpen={onOpen} />);
  fireEvent.click(screen.getByRole('button', { name: 'Move The sea up' }));
  expect(onOrder).toHaveBeenLastCalledWith(['sea', 'land', 'gone']);
  fireEvent.click(screen.getByRole('button', { name: 'Move The sea down' }));
  expect(onOrder).toHaveBeenLastCalledWith(['land', 'gone', 'sea']);
  // A map that left the library can still be taken out.
  fireEvent.click(screen.getByRole('button', { name: 'Remove No longer in the library' }));
  expect(onOrder).toHaveBeenLastCalledWith(['land', 'sea']);
  fireEvent.click(screen.getByText('The sea'));
  expect(onOpen).toHaveBeenCalledWith(CHOICES[1]);
  fireEvent.click(screen.getByRole('button', { name: 'Add another map' }));
  // Only maps the campaign does not hold yet are offered.
  expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['The skyScene']);
  fireEvent.click(screen.getByRole('option'));
  expect(onOrder).toHaveBeenLastCalledWith(['land', 'sea', 'gone', 'sky']);
});

it('keeps the further maps in reach when the first left the library, which can then be taken out or another put first', () => {
  const update = vi.fn();
  const campaign: Campaign = { id: 'one', name: 'One', createdAt: 1, worldMap: 'gone', worldMaps: ['gone', 'sea'] };
  render(<WorldMapCard app={{} as App} campaign={campaign} service={{ update } as unknown as CampaignService} worldMaps={{ choices: CHOICES, isLoading: false }} artwork={{ path: null, pending: false }} disabled={false} />);
  expect(screen.getByText('The sea')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Remove No longer in the library' }));
  expect(update).toHaveBeenLastCalledWith('one', { worldMaps: ['sea'] });
  fireEvent.click(screen.getByRole('button', { name: 'Move The sea up' }));
  expect(update).toHaveBeenLastCalledWith('one', { worldMaps: ['sea', 'gone'] });
  expect(screen.getByRole('button', { name: 'Move No longer in the library up' })).toHaveProperty('disabled', true);
});
