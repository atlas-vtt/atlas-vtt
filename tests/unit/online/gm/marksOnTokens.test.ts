import { describe, expect, it } from 'vitest';
import type { SceneState } from '../../../../src/app/online/gm/atlasView.ts';
import type { Measurements } from '../../../../src/app/pixi/measure/measurements';
import type { WallSegment } from '../../../../src/app/types/wallTypes';
import { ALL, NONE, ON_GOBLIN, toldOfGoblin } from './goblinMarks.ts';
import { ANA, BEN, cave, DARKNESS, names, started, TORCH } from './hiddenLightTable.ts';
import type { ShareHarness } from './shareHarness.ts';

/** Each mark on the goblin is told exactly to the players whose own picture shows it: what `player`'s page holds of them. */
const onGoblin = (table: ShareHarness, player: string): typeof ALL => toldOfGoblin(table.pages.of(player).last('marks'));

const withLurker = (state: SceneState, isHidden: boolean): SceneState => ({ ...state, objects: { ...state.objects, tokens: { ...state.objects.tokens, lurker: { ...state.objects.tokens['lurker']!, isHidden } } } });

describe.each([true, false])('marks on a token (Shared vision: %s)', (sharedVision) => {
  const at = { canvas: true, sharedVision, measurements: ON_GOBLIN };

  it('stay with a token players see while a hidden token\'s darkness lies over it', async () => {
    const table = await started(cave({ lurker: { isHidden: true, light: DARKNESS }, ambient: 1 }), at);
    expect(names(table.pages.of(ANA))).toEqual(['Ana', 'Goblin']);
    expect(onGoblin(table, ANA)).toEqual(ALL);
  });

  it('are not told of a token that only a hidden token lights, and go with it once its light\'s bearer is hidden', async () => {
    const lit = cave({ lurker: { light: TORCH } });
    const table = await started(lit, at);
    expect(onGoblin(table, ANA)).toEqual(ALL);
    await table.set(withLurker(lit, true));
    await table.advance(1000);
    expect(names(table.pages.of(ANA))).toEqual(['Ana']);
    expect(onGoblin(table, ANA)).toEqual(NONE);
    expect(onGoblin(await started(withLurker(lit, true), at), ANA)).toEqual(NONE);
  });

  it('come back with the token when the GM shows the bearer again', async () => {
    const dark = cave({ lurker: { isHidden: true, light: TORCH } });
    const table = await started(dark, { ...at, measurements: { ...ON_GOBLIN, live: null, ranges: null } as unknown as Measurements });
    await table.set(withLurker(dark, false));
    await table.advance(1000);
    expect(onGoblin(table, ANA)).toEqual({ ...NONE, aura: 1, kept: 2 });
  });
});

describe('marks on a token and who sees together', () => {
  it('go from a player as they leave a sight group and come as they join one, with nothing else happening', async () => {
    // Ben stands behind a wall from the goblin; Ana, who sees it, lets Ben see with her.
    const groups: Record<string, number | undefined> = { [ANA]: 1, [BEN]: 1 };
    const wall = { id: 'wall', kind: 'wall', type: 'solid', p1: { x: 0, y: 1400 }, p2: { x: 3000, y: 1400 } } as WallSegment;
    const state = cave({ lurker: {}, ambient: 1, ben: { x: 1500, y: 2000 }, walls: { wall } });
    const table = await started(state, { canvas: true, sharedVision: false, measurements: ON_GOBLIN, groupOf: (player) => groups[player] });
    expect(names(table.pages.of(BEN))).toContain('Goblin');
    expect(onGoblin(table, BEN)).toEqual(ALL);

    groups[BEN] = undefined;
    table.share.ownersChanged();
    await table.advance(1000);
    expect(names(table.pages.of(BEN))).not.toContain('Goblin');
    expect(onGoblin(table, BEN)).toEqual(NONE);
    expect(onGoblin(table, ANA)).toEqual(ALL);

    groups[BEN] = 1;
    table.share.ownersChanged();
    await table.advance(1000);
    expect(onGoblin(table, BEN)).toMatchObject({ aura: 1, kept: 2 });
  });
});

it('the GM\'s sight, which changes with every frame of a drag, asks for the marks alone, not for the players\' cursors on the GM\'s map', async () => {
  let shows = 0;
  const table = await started(cave({ lurker: {}, ambient: 1 }), { canvas: true, sharedVision: false, measurements: ON_GOBLIN, cursorsShown: () => (shows += 1) });
  table.settings = { ...table.settings, showCursors: true };
  await table.advance(1000);
  expect(shows).toBeGreaterThan(0);
  shows = 0;
  for (let frame = 0; frame < 30; frame += 1) {
    table.sightChanged();
    await table.advance(16);
  }
  expect(shows).toBe(0);
  expect(onGoblin(table, ANA)).toEqual(ALL);
});
