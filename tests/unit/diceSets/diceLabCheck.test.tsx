// @vitest-environment jsdom
import React, { useEffect, useState } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MotionGlobalConfig } from 'framer-motion';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

// jsdom has no WebGL: the tray shows its dice without pictures.
vi.mock('../../../src/app/dice3d/dieImages', () => ({ dieImage: () => null, drawDieImages: async () => undefined }));
import { TooltipProvider } from '../../../src/app/packages/components/primitives/tooltip';
import { DiceTab } from '../../../src/app/react/components/collection-settings/DiceTab';
import { DiceSetService } from '../../../src/app/services/diceSets/DiceSetService';
import type { DiceSet } from '../../../src/app/types/diceSetTypes';
import { memoryPresets } from '../../mocks/memoryPresets';

beforeAll(() => { MotionGlobalConfig.skipAnimations = true; });
afterAll(() => { MotionGlobalConfig.skipAnimations = false; });
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function Tab({ service, current }: { service: DiceSetService; current: DiceSet }): React.ReactElement {
  const [sets, setSets] = useState(() => service.list());
  useEffect(() => service.onChange(() => setSets(service.list())), [service]);
  return <TooltipProvider><DiceTab diceSet={current} diceSets={{ service, sets }} onPick={vi.fn()} /></TooltipProvider>;
}

type Stored = Array<Record<string, unknown> & { id: string }>;
const PERCENT = { id: 'percent', name: 'Percent', crit: 'none', dice: [{ count: 1, sides: 100 }] };

/** Opens the lab on the set `openId`; counts every write to the library. */
function setup(initial: Stored, openId: string) {
  vi.useFakeTimers();
  const storage = memoryPresets(initial);
  const writes = { count: 0 };
  const service = new DiceSetService({
    ...storage,
    create: (entry) => { writes.count++; storage.create(entry); },
    update: (id, change) => { writes.count++; storage.update(id, change); },
  });
  render(<Tab service={service} current={service.list().find((set) => set.id === openId)!} />);
  fireEvent.click(screen.getByRole('button', { name: 'Open dice lab' }));
  return { stored: () => storage.current().find((entry) => entry.id === openId), writes };
}

const lab = (): HTMLElement => screen.getByRole('dialog', { name: 'Dice lab' });
const toggle = (name: string): void => { fireEvent.click(within(lab()).getByRole('switch', { name })); };
const rest = (): void => { act(() => { vi.advanceTimersByTime(500); }); };

function pick(row: string, option: string): void {
  fireEvent.keyDown(within(lab()).getByRole('button', { name: new RegExp(`^${row}`) }), { key: 'Enter' });
  fireEvent.click(screen.getByRole('menuitemcheckbox', { name: new RegExp(`^${option}`) }));
}

describe('a roll-under check in the dice lab', () => {
  it('switches the check on and picks a degree, one write each', () => {
    const { stored, writes } = setup([PERCENT], 'percent');
    toggle('Roll-under check');
    expect(writes.count).toBe(1);
    expect(stored()?.check).toEqual({ kind: 'roll-under' });
    pick('Degree of success', "The roll's tens");
    expect(writes.count).toBe(2);
    expect(stored()?.check).toEqual({ kind: 'roll-under', degree: { kind: 'roll-tens' } });
    toggle('Roll-under check');
    expect(writes.count).toBe(3);
    expect(stored()).not.toHaveProperty('check');
  });

  it('writes and clears extra levels over 100 and the low-target crit, one write each', () => {
    const { stored, writes } = setup([{ ...PERCENT, check: { kind: 'roll-under', degree: { kind: 'roll-tens' }, autoPass: 5 } }], 'percent');
    toggle('Extra levels over 100');
    expect(writes.count).toBe(1);
    expect(stored()?.check).toEqual({ kind: 'roll-under', degree: { kind: 'roll-tens', overflow: true }, autoPass: 5 });
    toggle('Crit on the auto-pass face at a target of 0 or less');
    expect(writes.count).toBe(2);
    expect(stored()?.check).toEqual({ kind: 'roll-under', degree: { kind: 'roll-tens', overflow: true }, autoPass: 5, lowTargetCrit: true });
    toggle('Extra levels over 100');
    toggle('Crit on the auto-pass face at a target of 0 or less');
    expect(writes.count).toBe(4);
    expect(stored()?.check).toEqual({ kind: 'roll-under', degree: { kind: 'roll-tens' }, autoPass: 5 });
  });

  it('shows the low-target crit only once auto pass is set, and writes a typed number once typing rests', () => {
    const { stored, writes } = setup([{ ...PERCENT, check: { kind: 'roll-under' } }], 'percent');
    expect(within(lab()).queryByRole('switch', { name: /auto-pass face/ })).toBeNull();
    const autoPass = within(lab()).getByRole('spinbutton', { name: 'Auto pass at or under' });
    fireEvent.change(autoPass, { target: { value: '5' } });
    rest();
    expect(writes.count).toBe(1);
    expect(stored()?.check).toEqual({ kind: 'roll-under', autoPass: 5 });
    expect(within(lab()).getByRole('switch', { name: /auto-pass face/ })).toBeDefined();
  });

  it('sets the fewest levels and the levels a critical adds of the roll\'s tens', () => {
    const { stored } = setup([{ ...PERCENT, check: { kind: 'roll-under', degree: { kind: 'roll-tens' } } }], 'percent');
    fireEvent.change(within(lab()).getByRole('spinbutton', { name: 'Fewest levels on a pass' }), { target: { value: '1' } });
    fireEvent.change(within(lab()).getByRole('spinbutton', { name: 'Levels a critical adds' }), { target: { value: '3' } });
    rest();
    expect(stored()?.check).toEqual({ kind: 'roll-under', degree: { kind: 'roll-tens', least: 1, critLevels: 3 } });
  });

  it('waits for both bounds of a fumble range', () => {
    const { stored, writes } = setup([{ ...PERCENT, check: { kind: 'roll-under' } }], 'percent');
    fireEvent.change(within(lab()).getByRole('spinbutton', { name: 'Fumble from' }), { target: { value: '96' } });
    rest();
    expect(writes.count).toBe(0);
    fireEvent.change(within(lab()).getByRole('spinbutton', { name: 'Fumble while the target is under' }), { target: { value: '50' } });
    rest();
    expect(writes.count).toBe(1);
    expect(stored()?.check).toEqual({ kind: 'roll-under', fumble: { below: 50, from: 96 } });
  });

  it('shows a built-in set\'s check read-only', () => {
    setup([], 'builtin:percentile-check');
    expect(within(lab()).getByRole('switch', { name: 'Roll-under check' }).getAttribute('aria-disabled')).toBe('true');
    expect(within(lab()).getByRole('button', { name: /^Degree of success/ }).textContent).toContain('Bands: Hard and Extreme');
  });
});
