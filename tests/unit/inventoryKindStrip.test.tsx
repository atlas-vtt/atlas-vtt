// @vitest-environment jsdom
import React, { useState } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EVERYTHING, KindStrip, type KindChoice } from '../../src/app/react/components/inventory/KindStrip';

const KINDS = [
  { kind: 'Armour', count: 2, rarities: [{ rarity: 'Rare', count: 1 }, { rarity: 'Epic', count: 1 }] },
  { kind: 'Gear', count: 3, rarities: [] },
  { kind: 'Scroll', count: 1, rarities: [] },
  { kind: 'Weapon', count: 4, rarities: [{ rarity: 'Common', count: 4 }] },
];
let room = 1000;
let observers: (() => void)[] = [];
let chosen: KindChoice;

function Strip({ kinds = KINDS }: { kinds?: typeof KINDS }): React.JSX.Element {
  const [choice, setChoice] = useState(EVERYTHING);
  chosen = choice;
  return <KindStrip kinds={kinds} all={10} chosen={choice} onChoose={setChoice} label="Kinds" more="More kinds" glyph={() => null} />;
}
const shown = (): (string | null)[] => within(screen.getByRole('group')).getAllByRole('button').map((chip) => chip.textContent);
const chip = (name: string): HTMLElement => screen.getByRole('button', { name });

describe('the row of kinds over an inventory', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    room = 1000;
    observers = [];
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: () => void) { observers.push(callback); }
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    });
    // Every chip is 100 wide while it shows, the one for the rest 48, or 148 with a name.
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function width(this: HTMLElement) { return this.hidden ? 0 : this.hasAttribute('aria-label') ? (this.textContent === '' ? 48 : 148) : 100; });
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(() => room);
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('shows every kind where there is room, and puts what does not fit behind one button', () => {
    render(<Strip />);
    expect(shown()).toEqual(['All10', 'Armour2', 'Gear3', 'Scroll1', 'Weapon4']);
    cleanup();
    room = 380;
    render(<Strip />);
    expect(shown()).toEqual(['All10', 'Armour2', 'Gear3', '']);
    fireEvent.click(chip('More kinds'));
    expect(screen.getAllByRole('menuitemradio').map((entry) => entry.textContent)).toEqual(['Scroll1', 'Weapon4']);
  });

  it('chooses a kind behind the button, which then says its name', () => {
    room = 380;
    render(<Strip />);
    fireEvent.click(chip('More kinds'));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Weapon 4' }));
    expect(chosen).toEqual({ kind: 'Weapon', rarity: null });
    // With a name it takes more room, and one kind more goes behind it.
    expect(shown()).toEqual(['All10', 'Armour2', 'Weapon']);
    expect(chip('More kinds').getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByRole('menu')).toBeNull();
  });

  const move = (target: HTMLElement, by: number): void => {
    const event = new MouseEvent('pointermove', { bubbles: true });
    Object.defineProperties(event, { movementX: { value: by }, movementY: { value: 0 } });
    act(() => void target.dispatchEvent(event));
  };

  it('offers the rarities of a kind the pointer rests on, and narrows to one until it is lifted', () => {
    render(<Strip />);
    move(chip('Armour 2'), 3);
    expect(screen.queryByRole('menu')).toBeNull();
    act(() => void vi.advanceTimersByTime(400));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Epic 1' }));
    expect(chosen).toEqual({ kind: 'Armour', rarity: 'Epic' });
    fireEvent.click(chip('Remove the filter Epic'));
    expect(chosen).toEqual({ kind: 'Armour', rarity: null });
  });

  it('opens nothing for a pointer that does not move, nor for a kind without rarities', () => {
    render(<Strip />);
    move(chip('Armour 2'), 0);
    act(() => void vi.advanceTimersByTime(400));
    expect(screen.queryByRole('menu')).toBeNull();
    move(chip('Gear 3'), 3);
    act(() => void vi.advanceTimersByTime(400));
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('opens with the arrow down and closes with Escape', () => {
    render(<Strip />);
    fireEvent.keyDown(chip('Armour 2'), { key: 'ArrowDown' });
    expect(screen.getByRole('menu', { name: 'Armour' })).toBeTruthy();
    fireEvent.keyDown(chip('Armour 2'), { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('reckons with a kind that came while it did not fit', () => {
    room = 380;
    const strip = render(<Strip />);
    strip.rerender(<Strip kinds={[...KINDS, { kind: 'Wine', count: 1, rarities: [] }]} />);
    room = 560;
    act(() => observers.forEach((resized) => resized()));
    expect(shown()).toEqual(['All10', 'Armour2', 'Gear3', 'Scroll1', '']);
  });

  it('shows more again where the room grows', () => {
    room = 380;
    render(<Strip />);
    room = 1000;
    act(() => observers.forEach((resized) => resized()));
    expect(shown()).toHaveLength(5);
  });
});
