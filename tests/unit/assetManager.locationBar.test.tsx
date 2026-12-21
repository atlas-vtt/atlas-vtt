// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LocationBar } from '../../src/app/packages/components/asset-manager/components/LocationBar';
import { NavigationHistory } from '../../src/app/packages/components/asset-manager/NavigationHistory';
import { TooltipProvider } from '../../src/app/packages/components/primitives/tooltip';

afterEach(cleanup);

const sort = { sortBy: 'name', sortOptions: ['name', 'date'], setSortBy: vi.fn(), sortOrder: 'asc', setSortOrder: vi.fn() } as const;

function renderBar(navigationHistory: NavigationHistory): { back: ReturnType<typeof vi.fn>; forward: ReturnType<typeof vi.fn> } {
  const back = vi.fn();
  const forward = vi.fn();
  render(
    <TooltipProvider>
      <LocationBar
        activeTab="tokens" path={[]} onNavigateToFolder={vi.fn()}
        sel={{ ...sort, sortOptions: [...sort.sortOptions], navigationHistory, handleNavigateBack: back, handleNavigateForward: forward }}
      />
    </TooltipProvider>,
  );
  return { back, forward };
}

const button = (name: string): HTMLButtonElement => screen.getByRole('button', { name }) as HTMLButtonElement;

describe('Back and Forward in the location row', () => {
  it('stand first in the row and wait for a folder to step back to', () => {
    renderBar(new NavigationHistory());
    const row = document.querySelector('.atlas-asset-manager-location')!;
    expect(Array.from(row.querySelectorAll('button')).slice(0, 2)).toEqual([button('Back'), button('Forward')]);
    expect(button('Back').disabled).toBe(true);
    expect(button('Forward').disabled).toBe(true);
  });

  it('step through the folders opened', () => {
    const history = new NavigationHistory();
    history.push(null);
    history.push('crypt');
    const { back } = renderBar(history);
    expect(button('Forward').disabled).toBe(true);
    fireEvent.click(button('Back'));
    expect(back).toHaveBeenCalledTimes(1);
    cleanup();

    history.back();
    const { forward } = renderBar(history);
    expect(button('Back').disabled).toBe(true);
    fireEvent.click(button('Forward'));
    expect(forward).toHaveBeenCalledTimes(1);
  });
});
