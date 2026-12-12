// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DiceToast } from '../../src/app/react/components/dice/DiceToast';
import { rollLingerMs } from '../../src/app/dice3d/diceDisplay';
import type { DiceRollResult } from '../../src/app/types/diceTypes';

const roll: DiceRollResult = {
  id: 'r', timestamp: 0, formula: '1d20+5', modifiers: 5, total: 22,
  rolls: [{ die: 'd20', value: 17, max: 20 }],
};

function showCard(lingerMs?: number): { card: HTMLElement; onDismiss: ReturnType<typeof vi.fn> } {
  const onDismiss = vi.fn();
  const { container } = render(<DiceToast result={roll} phase="visible" {...(lingerMs !== undefined && { lingerMs })} onDismiss={onDismiss} useAvatar={() => null} />);
  const card = container.querySelector<HTMLElement>('.atlas-dice-toast');
  if (!card) throw new Error('no card');
  return { card, onDismiss };
}

function wait(ms: number): void {
  act(() => { vi.advanceTimersByTime(ms); });
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('a landed roll as a card', () => {
  it('leaves on its own after 4 s with Fast dice', () => {
    const { onDismiss } = showCard(rollLingerMs('fast'));
    wait(3999);
    expect(onDismiss).not.toHaveBeenCalled();
    wait(1);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('stands 10 s when its caller names no time', () => {
    const { onDismiss } = showCard();
    wait(9999);
    expect(onDismiss).not.toHaveBeenCalled();
    wait(1);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('stays while the pointer rests on it and goes on with the time left once it leaves', () => {
    const { card, onDismiss } = showCard(rollLingerMs('fast'));
    wait(3000);
    fireEvent.pointerEnter(card);
    wait(20000);
    expect(onDismiss).not.toHaveBeenCalled();
    fireEvent.pointerLeave(card);
    wait(999);
    expect(onDismiss).not.toHaveBeenCalled();
    wait(1);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('is dismissed at once by a click on it, but not by a click on Details', () => {
    const { card, onDismiss } = showCard(rollLingerMs('full'));
    fireEvent.click(screen.getByRole('button', { name: 'Details' }));
    expect(onDismiss).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Details' }).getAttribute('aria-expanded')).toBe('true');

    const total = card.querySelector<HTMLElement>('.atlas-dice-toast__total');
    if (!total) throw new Error('no total');
    fireEvent.click(total);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('is dismissed once by its close button', () => {
    const { onDismiss } = showCard(rollLingerMs('full'));
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss roll' }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
