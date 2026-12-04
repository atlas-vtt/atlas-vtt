// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { DiceDropdownMenu } from '../../src/app/react/components/dice/DiceDropdownMenu';
import { DiceRollLog } from '../../src/app/react/components/dice-log/DiceRollLog';
import { DiceTool } from '../../src/app/tools/DiceTool';
import type { RollingDice } from '../../src/app/types/diceSetTypes';
import type { DiceRollResult } from '../../src/app/types/diceTypes';
import { EventEmitter } from '../../src/app/utils/typedEmitter';

const store = vi.hoisted(() => ({ diceLog: [] as DiceRollResult[], local: new Map<string, unknown>(), tool: null as DiceTool | null }));
vi.mock('../../src/app/react/root/AtlasUIContext', () => ({
  useAtlasUI: () => ({
    app: { workspace: { on: () => ({}), offref: () => undefined }, loadLocalStorage: (key: string) => store.local.get(key) ?? null, saveLocalStorage: (key: string, value: unknown) => store.local.set(key, value) },
    view: { getViewType: () => 'atlas-vtt', serviceManager: { getToolController: () => ({ getDiceTool: () => store.tool }), getEventBus: () => undefined } },
  }),
}));
vi.mock('../../src/app/react/ViewStoreContext', () => ({
  useAtlasStore: (selector: (state: { isPlayerView: boolean; diceLog: DiceRollResult[] }) => unknown) => selector({ isPlayerView: false, diceLog: store.diceLog }),
}));
vi.mock('../../src/app/keyboard/mapHotkeys', () => ({ canRunMapHotkeys: () => true }));
vi.mock('../../src/app/react/components/dice/useDiceAvatar', () => ({ useDiceAvatar: () => null }));
vi.mock('../../src/app/packages/components/primitives/tooltip', () => ({
  LabelTooltip: ({ children }: { children: React.ReactNode }): React.ReactNode => children,
  TooltipProvider: ({ children }: { children: React.ReactNode }): React.ReactNode => children,
}));
beforeEach(() => { store.diceLog = []; store.local.clear(); store.tool = null; });
afterEach(cleanup);

const percentile: RollingDice = { dice: [{ count: 1, sides: 100 }], crit: 'roll-under' };
const checking: RollingDice = { ...percentile, check: { kind: 'roll-under' } };

function harness(rolling: RollingDice = checking): { tool: DiceTool; reopen: () => void } {
  const bus = new EventEmitter();
  const tool = new DiceTool(bus, () => rolling, { random: () => 0.5, rollId: () => crypto.randomUUID(), roller: () => 'GM', onFormulaError: () => undefined });
  let open = true;
  const view = render(<div />);
  const draw = (): void => view.rerender(<DiceDropdownMenu diceTool={tool} isOpen={open} onToggle={() => { open = !open; draw(); }} />);
  bus.on('dice-rolled', (result: DiceRollResult) => { store.diceLog = [result, ...store.diceLog]; draw(); });
  draw();
  return { tool, reopen: () => { open = true; draw(); } };
}

describe('roll-under checks through the dice tray', () => {
  it('rolls a typed target against the collection set', () => {
    const { tool } = harness();
    fireEvent.change(screen.getByRole('textbox', { name: 'Formula' }), { target: { value: '+65' } });
    fireEvent.click(screen.getByRole('button', { name: 'Roll' }));
    expect(tool.state.rollHistory[0]).toMatchObject({ formula: '1d100', total: 51, modifiers: 0, check: { target: 65, passed: true } });
  });

  it('rolls the selected d100 against the modifier', () => {
    const { tool } = harness();
    fireEvent.click(screen.getByRole('button', { name: 'd100' }));
    const modifier = screen.getByRole('textbox', { name: 'Modifier' });
    fireEvent.change(modifier, { target: { value: '65' } });
    fireEvent.blur(modifier);
    expect(screen.getByRole('textbox', { name: 'Formula' })).toHaveProperty('value', '1d100 + 65');
    fireEvent.click(screen.getByRole('button', { name: 'Roll' }));
    expect(tool.state.rollHistory[0]).toMatchObject({ formula: '1d100', total: 51, modifiers: 0, check: { target: 65, passed: true } });
  });

  it('uses the converted target when Enter rolls a typed formula', () => {
    const { tool } = harness();
    const formula = screen.getByRole('textbox', { name: 'Formula' });
    fireEvent.change(formula, { target: { value: '1d100 + 65' } });
    fireEvent.keyDown(formula, { key: 'Enter' });
    expect(tool.state.rollHistory[0]).toMatchObject({ formula: '1d100', total: 51, check: { target: 65, passed: true } });
  });

  it('adds the modifier to the dice for a set without a check', () => {
    const { tool } = harness(percentile);
    fireEvent.change(screen.getByRole('textbox', { name: 'Formula' }), { target: { value: '1d100 + 65' } });
    fireEvent.click(screen.getByRole('button', { name: 'Roll' }));
    expect(tool.state.rollHistory[0]).toMatchObject({ formula: '1d100 + 65', total: 116, modifiers: 65 });
    expect(tool.state.rollHistory[0]?.check).toBeUndefined();
  });

  it('keeps the target when the empty tray repeats its newest check', () => {
    const { tool, reopen } = harness();
    fireEvent.change(screen.getByRole('textbox', { name: 'Formula' }), { target: { value: '+65' } });
    fireEvent.click(screen.getByRole('button', { name: 'Roll' }));
    reopen();
    fireEvent.keyDown(document.body, { key: 'Enter' });
    expect(tool.state.rollHistory.map(({ formula, total, check }) => ({ formula, total, check }))).toEqual([
      { formula: '1d100', total: 51, check: { target: 65, passed: true } },
      { formula: '1d100', total: 51, check: { target: 65, passed: true } },
    ]);
  });

  it('keeps the target, advantage and source when a history row repeats a check', () => {
    const { tool } = harness({ ...checking, advantage: { kind: 'keep', tensOnly: true } });
    act(() => { tool.rollDice('+65', { type: 'statblock', abilityName: 'Melee' }, undefined, { advantage: 'advantage' }); });
    fireEvent.click(screen.getByRole('button', { name: /^Roll history/ }));
    fireEvent.click(within(screen.getByRole('list', { name: 'Roll history' })).getByRole('button', { name: 'Roll 1d100 · Advantage again' }));
    expect(tool.state.rollHistory[0]).toMatchObject({ formula: '1d100', total: 51, check: { target: 65, passed: true }, advantage: 'advantage', source: { type: 'statblock', abilityName: 'Melee' } });
    expect(tool.state.rollHistory).toHaveLength(2);
  });

  it('keeps the target, advantage and source when the dice log repeats a check', () => {
    const tool = new DiceTool(new EventEmitter(), () => ({ ...checking, advantage: { kind: 'keep', tensOnly: true } }), {
      random: () => 0.5, rollId: () => crypto.randomUUID(), roller: () => 'GM', onFormulaError: () => undefined,
    });
    const entry = tool.rollDice('+65', { type: 'statblock', abilityName: 'Melee' }, undefined, { advantage: 'advantage' });
    expect(entry).not.toBeNull();
    store.diceLog = entry ? [entry] : [];
    store.tool = tool;
    // jsdom has no scrolling implementation; the real log scrolls to the newest entry on mount.
    const scrollTo = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollTo');
    Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: () => undefined });
    try {
      const { container } = render(<DiceRollLog isOpen onClose={() => undefined} />);
      fireEvent.click(container.querySelector<HTMLButtonElement>('.dice-log-entry__repeat')!);
      expect(tool.state.rollHistory[0]).toMatchObject({ formula: '1d100', total: 51, check: { target: 65, passed: true }, advantage: 'advantage', source: { type: 'statblock', abilityName: 'Melee' } });
      expect(tool.state.rollHistory).toHaveLength(2);
    } finally {
      if (scrollTo) Object.defineProperty(HTMLElement.prototype, 'scrollTo', scrollTo);
      else Reflect.deleteProperty(HTMLElement.prototype, 'scrollTo');
    }
  });
});
