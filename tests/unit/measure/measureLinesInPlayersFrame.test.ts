// @vitest-environment jsdom
import type { Container, Graphics } from 'pixi.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MeasurementSettings } from '../../../src/app/grid/measurementFormat';
import { NO_MOVEMENT_RULES } from '../../../src/app/measure/movementRules';
import { MEASURE_MOTION } from '../../../src/app/pixi/measure/measurePresence';
import { measuresPicture } from '../../../src/app/pixi/picture/viewPictureParts';
import type { TokenEntity } from '../../../src/app/types';
import { GRID, measureScene, type MeasureScene } from '../../helpers/measureScene';
import { picturesOf, playersFrame } from '../../helpers/pictures';
import { FRAME } from '../../mocks/playerFrameSource';

/** The TV's fixed scale: the players' frame does not follow the GM's zoom. */
const TV_SCALE = 1;
const BANDED: MeasurementSettings = {
  mode: 'abstract', unitType: 'feet', unitDistance: 5, ruleDistance: 5, diagonalRule: 'equidistant', coneAngle: 90,
  rangeBands: [{ name: 'Melee', maxSquares: 1 }, { name: 'Close', maxSquares: 3 }],
};
const cell = (col: number, row: number): { x: number; y: number } => ({ x: (col + 0.5) * GRID, y: (row + 0.5) * GRID });
const HERO = { id: 'hero', ...cell(1, 1) };
const GOBLIN = { id: 'goblin', ...cell(5, 1) };

let current: MeasureScene | undefined;
afterEach(() => {
  current?.destroy();
  current = undefined;
  vi.useRealTimers();
});

function zoomTo(s: MeasureScene, zoom: number): void {
  s.viewport.scale.set(zoom);
  s.viewport.position.set(0, 0);
  s.viewport.emit('zoomed', { viewport: s.viewport, type: 'wheel' });
}

function shown(view: Container): boolean {
  for (let at: Container | null = view; at; at = at.parent) if (!at.visible) return false;
  return true;
}

/** Whether anything is drawn on a measurement line: an empty one shows nothing however it is scaled. */
function drawn(line: Container): boolean {
  return (line.getChildByLabel('measure-accent') as Graphics).context.instructions.length > 0;
}

/** Every measurement line that shows, by its label, and the scale its screen-pixel strokes are drawn at: its width on screen is the stroke times this times the camera's zoom. */
function lines(s: MeasureScene): number[] {
  const all = s.viewport.getChildrenByLabel('measure-line', true) as Container[];
  return all.filter((line) => shown(line) && drawn(line)).map((line) => line.scale.x);
}

/** The labels of the range marks, as large as they stand. */
function rangeLabels(s: MeasureScene): number[] {
  return s.measure.ranges.view.getChildByLabel('range-labels')!.getChildrenByLabel('measure-label', true).filter((view) => shown(view as Container)).map((view) => view.scale.x);
}

/** A map with the hero on it, measured by `BANDED`, the measure tool in hand. */
function mapWithHero(): MeasureScene {
  vi.useFakeTimers();
  const s = (current = measureScene());
  s.store.getState().addTokens([{ kind: 'token', imagePath: '', size: 1, ...HERO } as TokenEntity, { kind: 'token', imagePath: '', size: 1, ...GOBLIN } as TokenEntity]);
  s.measure.measurementSettingsProvider = () => BANDED;
  s.measure.rangeSources = {
    tokenAt: (x, y) => [HERO, GOBLIN].find((token) => Math.hypot(token.x - x, token.y - y) < GRID / 2)?.id ?? null,
    movement: { rules: () => NO_MOVEMENT_RULES, speedOf: () => null, prepare: () => undefined },
  };
  s.store.getState().setActiveTool('measure');
  return s;
}

/** What the players' frame shows of the lines and the range labels, at TV scale, every token seen. */
function inPlayersFrame(s: MeasureScene): Reading {
  const seesAll = { playersSeeInFrame: () => (): boolean => true };
  const pictures = picturesOf({ measures: measuresPicture(s.measure, () => seesAll) });
  return pictures.capture(playersFrame({ ...FRAME, scale: TV_SCALE }), () => read(s));
}

interface Reading { lines: number[]; rangeLabels: number[] }

function read(s: MeasureScene): Reading {
  return { lines: lines(s), rangeLabels: rangeLabels(s) };
}

/** The players' frame at TV scale with the GM at zoom 1 and then zoomed out 4×, and the GM's own view at 4× before and after that frame. */
function zoomingOut(s: MeasureScene): { onTv: Reading; far: Reading; gm: Reading; gmAfter: Reading } {
  // What came onto the map has finished coming.
  vi.advanceTimersByTime(MEASURE_MOTION.enter.ms + 50);
  const onTv = inPlayersFrame(s);
  zoomTo(s, 0.25);
  const gm = read(s);
  const far = inPlayersFrame(s);
  return { onTv, far, gm, gmAfter: read(s) };
}

describe('measurement lines in the players\' frame', () => {
  it('stand as wide on the TV however far out the GM zooms: a kept ruler, and the ring a live area puts on a token', () => {
    const s = mapWithHero();
    s.store.getState().addMeasure({ shape: 'ruler', points: [cell(4, 4), cell(8, 4)] });
    s.store.getState().setMeasureTool({ mode: 'circle' });
    s.pointer('pointerdown', HERO.x - GRID, HERO.y);
    s.pointer('pointermove', HERO.x + GRID, HERO.y);
    const { onTv, far, gm, gmAfter } = zoomingOut(s);
    // The kept ruler and the circle's ring on the hero; the circle's outline is the GM's alone.
    expect(onTv.lines).toHaveLength(2);
    expect(gm.lines.every((scale) => Math.abs(scale - 4) < 1e-9)).toBe(true);
    expect(far).toEqual(onTv);
    expect(gmAfter).toEqual(gm);
  });

  it('stand as wide on the TV however far out the GM zooms: the Ranges mode\'s rings and the range check, lines and labels', () => {
    const s = mapWithHero();
    s.store.getState().setMeasureTool({ mode: 'ranges' });
    s.store.getState().setSelection(['hero']);
    s.pointer('pointerdown', HERO.x, HERO.y);
    s.pointer('pointerup', HERO.x, HERO.y);
    s.pointer('pointermove', GOBLIN.x, GOBLIN.y);
    expect(s.measure.ranges.texts).toEqual({ check: 'Close', rings: ['Melee'] });
    const { onTv, far, gm, gmAfter } = zoomingOut(s);
    // The hero's Melee ring and the check to the goblin, each a line and a label.
    expect(onTv.lines).toHaveLength(2);
    expect(onTv.rangeLabels).toHaveLength(2);
    expect(gm.lines.every((scale) => Math.abs(scale - 4) < 1e-9)).toBe(true);
    expect(far).toEqual(onTv);
    expect(gmAfter).toEqual(gm);
  });
});
