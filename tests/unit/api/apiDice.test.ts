// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import { ATLAS_VIEW_TYPE } from '../../../src/app/atlasViewType';
import { createAtlasApi } from '../../../src/app/api/atlasApi';
import type { OffMapRolls } from '../../../src/app/services/statblockRolls';
import type { DiceRollResult } from '../../../src/app/types/diceTypes';
import { collectionRolls } from '../../../src/app/services/collectionRolls';
import type { CollectionSettings } from '../../../src/app/types/collectionSettingsTypes';

const collections = vi.hoisted(() => new Map<string, unknown>());
vi.mock(import('../../../src/app/services/AssetService'), async (importOriginal) => ({
  ...await importOriginal(),
  AssetService: { getInstance: () => ({ getCollectionSettings: (id: string) => collections.get(id) ?? { conditions: [] } }) } as never,
}));

const settings = (picked: Partial<CollectionSettings>): CollectionSettings => ({ conditions: [], ...picked });
collections.set('two-d6', settings({ dice: { defaultRoll: '2d6', crit: 'none' } }));
collections.set('d20', settings({ diceSetId: 'builtin:d20' }));
collections.set('no-dice', settings({}));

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
    expect(rollDice).toHaveBeenLastCalledWith('1d8-1', { type: 'statblock' }, undefined, undefined);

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
    expect(roll).toHaveBeenCalledWith('1d20+5', { type: 'statblock', tokenName: 'Rules' }, undefined);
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

describe('AtlasApi dice.roll by a collection\'s dice', () => {
  function offMapApi(app: App): { api: ReturnType<typeof createAtlasApi>; show: ReturnType<typeof vi.fn> } {
    const show = vi.fn();
    const api = createAtlasApi(app, () => app, '0.23.1', {
      openAssetManager: () => undefined,
      openStartPage: () => Promise.resolve(null),
      rollOffMap: (doc) => ({ ...collectionRolls(app, () => null), show, document: doc }),
    });
    return { api, show };
  }
  const shown = (show: ReturnType<typeof vi.fn>): DiceRollResult => show.mock.calls.at(-1)![0] as DiceRollResult;

  it('rolls a bare bonus with the dice of the collection it names', () => {
    const { api, show } = offMapApi(makeApp());
    expect(api.dice.roll('+6', { collectionId: 'two-d6' })).toBe(true);
    expect(shown(show).formula).toBe('2d6+6');
    expect(shown(show).rolls.map((die) => die.die)).toEqual(['d6', 'd6']);
  });

  it('rolls as before without a collection, or with one that has no dice of its own', () => {
    const { api, show } = offMapApi(makeApp());
    expect(api.dice.roll('+6')).toBe(true);
    expect(shown(show).formula).toBe('1d20+6');
    expect(api.dice.roll('+6', { collectionId: 'no-dice' })).toBe(true);
    expect(shown(show).formula).toBe('1d20+6');
  });

  it('rolls advantage on a bare bonus by the collection\'s dice set', () => {
    const { api, show } = offMapApi(makeApp());
    expect(api.dice.roll('+6', { collectionId: 'd20', advantage: 'advantage' })).toBe(true);
    expect(shown(show).rolls.filter((die) => die.die === 'd20')).toHaveLength(2);
    expect(shown(show).total).toBe(Math.max(...shown(show).rolls.map((die) => die.value)) + 6);
  });

  it('hands the open map\'s dice tool the collection\'s set, and no set without a collection', () => {
    const rollDice = vi.fn((formula: string) => makeResult(formula));
    const app = makeApp({ mapTool: { rollDice } });
    const api = createAtlasApi(app, () => app, '0.23.1');
    expect(api.dice.roll('+6', { collectionId: 'two-d6', advantage: 'disadvantage' })).toBe(true);
    expect(rollDice).toHaveBeenLastCalledWith('+6', { type: 'statblock' }, undefined, {
      set: expect.objectContaining({ dice: [{ count: 2, sides: 6 }] }), advantage: 'disadvantage',
    });
    expect(api.dice.roll('+6', { collectionId: 'no-dice' })).toBe(true);
    expect(rollDice).toHaveBeenLastCalledWith('+6', { type: 'statblock' }, undefined, undefined);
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
