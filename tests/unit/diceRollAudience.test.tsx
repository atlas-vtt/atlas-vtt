// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { RollShare } from '../../src/app/online/gm/RollShare';
import { DiceRollDisplay, type DiceRollSubscription, type RollOptions } from '../../src/app/react/components/dice/DiceRollDisplay';
import { AtlasUIContext } from '../../src/app/react/root/AtlasUIContext';
import { SettingsService } from '../../src/app/services/SettingsService';
import type { DiceRollResult } from '../../src/app/types/diceTypes';
import { createInMemoryApp } from '../mocks/inMemoryVault';

vi.mock('../../src/app/dice3d/stagePool', () => ({ canShowDice: () => false, warmStages: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('tells the GM who keeps their own rolls to themselves that a player\'s roll, and one they chose to show, is everybody\'s', () => {
  const { app } = createInMemoryApp();
  const settings = new SettingsService(app);
  vi.spyOn(SettingsService, 'forApp').mockReturnValue(settings);
  settings.set('localPlayerView', { ...settings.get('localPlayerView'), showDiceRolls: false });
  let onRoll: ((result: DiceRollResult, options: RollOptions) => void) | undefined;
  const subscribe: DiceRollSubscription = (handler) => { onRoll = handler; return () => undefined; };
  const { container } = render(<AtlasUIContext.Provider value={{ app, view: null, pixiApp: null, renderer: null }}><DiceRollDisplay subscribe={subscribe} /></AtlasUIContext.Provider>);
  const share = new RollShare({} as ConstructorParameters<typeof RollShare>[0]);
  const heard = (id: string, make: (roll: () => void) => void): string => {
    act(() => make(() => onRoll?.({ id, formula: '1d20', rolls: [], crit: null, total: 7 } as unknown as DiceRollResult, { muted: false })));
    return (container.ownerDocument.querySelector('[aria-live="polite"]')?.textContent ?? '').replace(/^.*7\. /, '');
  };
  expect(heard('own', (roll) => roll())).toBe('Only you see this roll.');
  expect(heard('player', (roll) => share.rollAs('ana', roll))).toBe('Shown to players.');
  expect(heard('shown', (roll) => share.rollAs('gm', roll, {}, true))).toBe('Shown to players.');
  expect(heard('gm', (roll) => share.rollAs('gm', roll))).toBe('Only you see this roll.');
  expect(heard('within a player\'s', (roll) => share.rollAs('ana', () => share.rollAs('gm', roll)))).toBe('Only you see this roll.');
  expect(heard('within a shown one', (roll) => share.rollAs('gm', () => share.rollAs('gm', roll), {}, true))).toBe('Only you see this roll.');
  expect(heard('after one within', (roll) => share.rollAs('ana', () => { share.rollAs('gm', () => undefined); roll(); }))).toBe('Shown to players.');
});
