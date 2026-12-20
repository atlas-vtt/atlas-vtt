// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import { ATLAS_VIEW_TYPE } from '../../../src/app/atlasViewType';
import { createAtlasApi } from '../../../src/app/api/atlasApi';
import type { OffMapRolls } from '../../../src/app/services/statblockRolls';
import type { DiceRollResult } from '../../../src/app/types/diceTypes';

function makeResult(formula: string, total = 9): DiceRollResult {
  return {
    id: 'roll-1',
    timestamp: 1,
    formula,
    rolls: [{ sides: 6, value: 4 }],
    modifiers: 3,
    total,
  };
}

function makeApp(options?: { mapTool?: { rollDice: ReturnType<typeof vi.fn> }; mapShown?: boolean; mapDoc?: Document }): App {
  const leaves = options?.mapTool
    ? [{
        view: {
          viewId: 'map-1',
          containerEl: {
            ownerDocument: options.mapDoc ?? document,
            isShown: () => options.mapShown ?? true,
          },
          serviceManager: {
            getToolController: () => ({ getDiceTool: () => options.mapTool }),
          },
        },
      }]
    : [];
  return {
    workspace: {
      getLeavesOfType: (type: string) => (type === ATLAS_VIEW_TYPE ? leaves : []),
      getActiveViewOfType: () => null,
      getMostRecentLeaf: () => null,
      on: () => ({}),
      offref: () => undefined,
      trigger: () => undefined,
    },
  } as unknown as App;
}

describe('AtlasApi dice.roll', () => {
  it('rolls normalized formulas through the open map dice tool with label and advantage', () => {
    const rollDice = vi.fn((formula: string) => makeResult(formula));
    const app = makeApp({ mapTool: { rollDice }, mapShown: true });
    const api = createAtlasApi(app, () => app, '0.23.1');

    expect(Object.isFrozen(api.dice)).toBe(true);
    expect(api.dice.roll('2d6 + 3', { label: 'Monster Manual', abilityName: 'Bite', advantage: 'advantage' })).toBe(true);
    expect(rollDice).toHaveBeenCalledTimes(1);
    expect(rollDice).toHaveBeenCalledWith(
      '2d6+3',
      { type: 'statblock', tokenName: 'Monster Manual', abilityName: 'Bite' },
      undefined,
      { advantage: 'advantage' },
    );
  });

  it('normalizes Unicode minus and rejects non-roll formulas', () => {
    const rollDice = vi.fn((formula: string) => makeResult(formula));
    const app = makeApp({ mapTool: { rollDice } });
    const api = createAtlasApi(app, () => app, '0.23.1');

    expect(api.dice.roll('1d8 − 1')).toBe(true);
    expect(rollDice).toHaveBeenLastCalledWith('1d8-1', { type: 'statblock' });

    expect(api.dice.roll('5')).toBe(false);
    expect(api.dice.roll('not dice')).toBe(false);
    expect(api.dice.roll('')).toBe(false);
    expect(api.dice.roll(42 as unknown as string)).toBe(false);
    expect(rollDice).toHaveBeenCalledTimes(1);
  });

  it('falls back to off-map rolling in the requested window document when no map is open', () => {
    const app = makeApp();
    const popoutDoc = document.implementation.createHTMLDocument('Popout');
    const show = vi.fn();
    const roll = vi.fn((formula: string) => makeResult(formula));
    const rollOffMap = vi.fn((doc: Document): OffMapRolls => ({
      roll,
      show,
      document: doc,
    }));

    const api = createAtlasApi(app, () => app, '0.23.1', {
      openAssetManager: () => undefined,
      openStartPage: () => Promise.resolve(null),
      rollOffMap,
    });

    expect(api.dice.roll('1d20+5', { label: 'Rules', document: popoutDoc })).toBe(true);
    expect(rollOffMap).toHaveBeenCalledWith(popoutDoc);
    expect(roll).toHaveBeenCalledWith('1d20+5', { type: 'statblock', tokenName: 'Rules' });
    expect(show).toHaveBeenCalledWith(expect.objectContaining({ formula: '1d20+5' }), false);
  });

  it('also shows the roll in a pop-out window when the open map is in the main window', () => {
    const rollDice = vi.fn((formula: string) => makeResult(formula));
    const app = makeApp({ mapTool: { rollDice }, mapShown: true, mapDoc: document });
    const popoutDoc = document.implementation.createHTMLDocument('Popout');
    const show = vi.fn();
    const rollOffMap = vi.fn((doc: Document): OffMapRolls => ({
      roll: vi.fn(),
      show,
      document: doc,
    }));

    const api = createAtlasApi(app, () => app, '0.23.1', {
      openAssetManager: () => undefined,
      openStartPage: () => Promise.resolve(null),
      rollOffMap,
    });

    expect(api.dice.roll('d12', { document: popoutDoc })).toBe(true);
    expect(rollDice).toHaveBeenCalledTimes(1);
    expect(show).toHaveBeenCalledWith(expect.objectContaining({ formula: 'd12' }), true);
  });

  it('returns false and does nothing after Atlas unloads', () => {
    const rollDice = vi.fn((formula: string) => makeResult(formula));
    const app = makeApp({ mapTool: { rollDice } });
    let running: App | null = app;
    const api = createAtlasApi(app, () => running, '0.23.1');

    running = null;
    expect(api.dice.roll('2d6')).toBe(false);
    expect(rollDice).not.toHaveBeenCalled();
  });
});

describe('AtlasApi dice.rolls', () => {
  it('gives a text\'s words and rolls by the statblock text rule, which put together are the text', () => {
    const api = createAtlasApi(makeApp(), () => null, '0.23.1');
    const text = 'Hit: 7 (2d6 + 3) slashing, versatile 1d8/1d10, ATK: +4';
    const pieces = api.dice.rolls(text);
    expect(pieces.filter((piece) => piece.formula !== null).map((piece) => [piece.text, piece.formula])).toEqual([
      ['2d6 + 3', '2d6+3'], ['1d8', '1d8'], ['1d10', '1d10'], ['ATK: +4', '+4'],
    ]);
    expect(pieces.map((piece) => piece.text).join('')).toBe(text);
  });
});
