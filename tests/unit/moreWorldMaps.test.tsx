// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { MoreWorldMaps } from '../../src/app/react/components/dashboard/MoreWorldMaps';
import type { WorldMapChoice } from '../../src/app/react/components/dashboard/libraryPictures';

afterEach(cleanup);

const choice = (id: string, name: string): WorldMapChoice => ({ id, name, kind: 'scene', thumbnailUrl: null });
const CHOICES = [choice('land', 'The land'), choice('sea', 'The sea'), choice('sky', 'The sky')];

it('moves, removes and adds the further world maps, and opens one for its pins', () => {
  const onOrder = vi.fn();
  const onOpen = vi.fn();
  render(<MoreWorldMaps order={['land', 'sea', 'gone']} choices={CHOICES} disabled={false} onOrder={onOrder} onOpen={onOpen} />);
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
