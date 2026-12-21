// @vitest-environment jsdom
import { GraphicsContext, Text, type Container, type Graphics } from 'pixi.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MeasurementSettings } from '../../../src/app/grid/measurementFormat';
import { NO_MOVEMENT_RULES } from '../../../src/app/measure/movementRules';
import { MEASURE_MOTION } from '../../../src/app/pixi/measure/measurePresence';
import { measuresPicture } from '../../../src/app/pixi/picture/viewPictureParts';
import { labelScale } from '../../../src/app/pixi/utils/measureLabelLayout';
import type { TokenEntity } from '../../../src/app/types';
import { finishMeasureExits, GRID, measureScene, type MeasureScene } from '../../helpers/measureScene';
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
const SEES_ALL = { playersSeeInFrame: () => (): boolean => true };

let current: MeasureScene | undefined;
afterEach(() => {
  current?.destroy();
  current = undefined;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function zoomTo(s: MeasureScene, zoom: number): void {
  s.viewport.scale.set(zoom);
  s.viewport.position.set(0, 0);
  s.viewport.emit('zoomed', { viewport: s.viewport, type: 'wheel' });
}

/** Where the pointer is over the world point `at` with the camera at `zoom` and the origin in the corner. */
function pointAt(s: MeasureScene, type: 'pointerdown' | 'pointermove', at: { x: number; y: number }, zoom: number): void {
  s.pointer(type, at.x * zoom, at.y * zoom);
}

function shown(view: Container): boolean {
  for (let at: Container | null = view; at; at = at.parent) if (!at.visible) return false;
  return true;
}

const accentOf = (line: Container): Graphics => line.getChildByLabel('measure-accent') as Graphics;

/** Every measurement line that shows with anything drawn on it: an empty one shows nothing however it is scaled. */
function shownLines(s: MeasureScene): Container[] {
  const all = s.viewport.getChildrenByLabel('measure-line', true) as Container[];
  return all.filter((line) => shown(line) && accentOf(line).context.instructions.length > 0);
}

/**
 * Each line that shows: the scale its screen-pixel strokes are drawn at (its width on screen is the
 * stroke times this times the camera's zoom), and the box its colour covers in those pixels.
 */
function lines(s: MeasureScene): { scale: number; box: number[] }[] {
  return shownLines(s).map((line) => {
    const { minX, minY, maxX, maxY } = accentOf(line).context.bounds;
    return { scale: line.scale.x, box: [minX, minY, maxX, maxY].map(Math.round) };
  });
}

/** The labels of the range marks that show: how large they stand, and where. */
function rangeLabels(s: MeasureScene): number[][] {
  const labels = s.measure.ranges.view.getChildByLabel('range-labels')!.getChildrenByLabel('measure-label', true) as Container[];
  return labels.filter(shown).map((view) => [view.scale.x, Math.round(view.x), Math.round(view.y)]);
}

/** Every measurement label, or only those that show, by what it says: how large it stands. */
function labelsShown(s: MeasureScene, all = false): Record<string, number> {
  const views = s.viewport.getChildrenByLabel('measure-label', true) as Container[];
  return Object.fromEntries(views.filter((view) => all || shown(view)).map((view) => [view.children.find((child): child is Text => child instanceof Text)!.text, view.scale.x]));
}

/** A map with the hero and the goblin on it, measured by `settings`, the measure tool in hand. */
function mapWithHero(settings: MeasurementSettings = BANDED): MeasureScene {
  vi.useFakeTimers();
  const s = (current = measureScene());
  s.store.getState().addTokens([{ kind: 'token', imagePath: '', size: 1, ...HERO } as TokenEntity, { kind: 'token', imagePath: '', size: 1, ...GOBLIN } as TokenEntity]);
  s.measure.measurementSettingsProvider = () => settings;
  s.measure.rangeSources = {
    tokenAt: (x, y) => [HERO, GOBLIN].find((token) => Math.hypot(token.x - x, token.y - y) < GRID / 2)?.id ?? null,
    movement: { rules: () => NO_MOVEMENT_RULES, speedOf: () => null, prepare: () => undefined },
  };
  s.store.getState().setActiveTool('measure');
  return s;
}

/** A kept ruler, and a live circle that rings the hero. */
function rulerAndRing(): MeasureScene {
  const s = mapWithHero();
  s.store.getState().addMeasure({ shape: 'ruler', points: [cell(4, 4), cell(8, 4)] });
  s.store.getState().setMeasureTool({ mode: 'circle' });
  s.pointer('pointerdown', HERO.x - GRID, HERO.y);
  s.pointer('pointermove', HERO.x + GRID, HERO.y);
  return s;
}

/** The Ranges mode's rings around the hero, and its check to the goblin. */
function rangesToGoblin(): MeasureScene {
  const s = mapWithHero();
  s.store.getState().setMeasureTool({ mode: 'ranges' });
  s.store.getState().setSelection(['hero']);
  s.pointer('pointerdown', HERO.x, HERO.y);
  s.pointer('pointerup', HERO.x, HERO.y);
  s.pointer('pointermove', GOBLIN.x, GOBLIN.y);
  return s;
}

/** Runs `read` while the players' frame at `scale` renders, the players seeing what `tokens` says. */
function inFrame<T>(s: MeasureScene, read: () => T, scale = TV_SCALE, tokens = SEES_ALL): T {
  const pictures = picturesOf({ measures: measuresPicture(s.measure, () => tokens) });
  return pictures.capture(playersFrame({ ...FRAME, scale }), read);
}

interface Reading { lines: { scale: number; box: number[] }[]; rangeLabels: number[][] }

function read(s: MeasureScene): Reading {
  return { lines: lines(s), rangeLabels: rangeLabels(s) };
}

/** What the players' frame shows of the lines and the range labels, at TV scale, every token seen. */
const inPlayersFrame = (s: MeasureScene): Reading => inFrame(s, () => read(s));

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
    const s = rulerAndRing();
    const { onTv, far, gm, gmAfter } = zoomingOut(s);
    // The kept ruler and the circle's ring on the hero; the circle's outline is the GM's alone.
    expect(onTv.lines).toHaveLength(2);
    expect(gm.lines.every(({ scale }) => Math.abs(scale - 4) < 1e-9)).toBe(true);
    expect(far).toEqual(onTv);
    expect(gmAfter).toEqual(gm);
  });

  it('stand as wide on the TV however far out the GM zooms: the Ranges mode\'s rings and the range check, lines and labels', () => {
    const s = rangesToGoblin();
    expect(s.measure.ranges.texts).toEqual({ check: 'Close', rings: ['Melee'] });
    const { onTv, far, gm, gmAfter } = zoomingOut(s);
    // The hero's Melee ring and the check to the goblin, each a line and a label.
    expect(onTv.lines).toHaveLength(2);
    expect(onTv.rangeLabels).toHaveLength(2);
    expect(gm.lines.every(({ scale }) => Math.abs(scale - 4) < 1e-9)).toBe(true);
    expect(far).toEqual(onTv);
    expect(gmAfter).toEqual(gm);
  });

  it.each([
    ['a kept ruler and the ring a live area puts on a token', rulerAndRing],
    ['the Ranges mode\'s rings and the range check', rangesToGoblin],
  ])('are inked for the TV once, not again at every frame while nothing changes: %s', (_name, scene) => {
    const s = scene();
    vi.advanceTimersByTime(MEASURE_MOTION.enter.ms + 50);
    zoomTo(s, 0.25);
    const strokes = vi.spyOn(GraphicsContext.prototype, 'stroke');
    const first = inPlayersFrame(s);
    expect(strokes).toHaveBeenCalled();
    strokes.mockClear();
    const after = [inPlayersFrame(s), inPlayersFrame(s)];
    expect(strokes).not.toHaveBeenCalled();
    expect(after).toEqual([first, first]);
  });

  it('show on the TV a measurement as it is now, once it changed, as the GM sees it at the TV\'s zoom', () => {
    const s = mapWithHero();
    const zoom = 0.25;
    zoomTo(s, zoom);
    pointAt(s, 'pointerdown', cell(4, 4), zoom);
    pointAt(s, 'pointermove', cell(8, 4), zoom);
    const before = inPlayersFrame(s);
    pointAt(s, 'pointermove', cell(8, 8), zoom);
    const after = inPlayersFrame(s);
    zoomTo(s, TV_SCALE);
    expect(after).not.toEqual(before);
    expect(after).toEqual(read(s));
  });

  it('let go of all they inked for the TV once they leave the map, keeping one drawing for it however many frames and zooms', () => {
    const s = mapWithHero();
    s.store.getState().addMeasure({ shape: 'ruler', points: [cell(4, 4), cell(8, 4)] });
    vi.advanceTimersByTime(MEASURE_MOTION.enter.ms + 50);
    const contexts = new Set<GraphicsContext>();
    const collect = (): void => {
      for (const line of shownLines(s)) for (const g of line.children as Graphics[]) contexts.add(g.context);
    };
    for (const zoom of [0.25, 0.5]) {
      zoomTo(s, zoom);
      collect();
      for (let frame = 0; frame < 3; frame++) inFrame(s, collect);
    }
    // The dark bands and the colour, each as the GM sees it and as the TV does.
    expect(contexts.size).toBe(4);
    s.store.getState().clearMeasures();
    finishMeasureExits();
    expect([...contexts].filter((context) => !context.destroyed)).toEqual([]);
  });
});

describe('measurement labels in the players\' frame', () => {
  it('keep the rings\' labels apart as they stand at the TV\'s zoom, wherever the GM\'s zoom put them', () => {
    const s = mapWithHero({
      ...BANDED,
      rangeBands: [{ name: 'Melee', maxSquares: 1 }, { name: 'Close', maxSquares: 2 }, { name: 'Far', maxSquares: 3 }, { name: 'Beyond', maxSquares: 9 }],
    });
    s.store.getState().setMeasureTool({ mode: 'ranges' });
    s.store.getState().setSelection(['hero']);
    s.click(HERO.x, HERO.y);
    s.pointer('pointermove', HERO.x, HERO.y + 6 * GRID);
    expect(s.measure.ranges.texts).toEqual({ check: '', rings: ['Melee', 'Close', 'Far'] });
    const tvScale = 0.5;
    const onTv = [3, 0.25].map((zoom) => {
      zoomTo(s, zoom);
      return inFrame(s, () => rangeLabels(s), tvScale);
    });
    zoomTo(s, tvScale);
    expect(onTv).toEqual([rangeLabels(s), rangeLabels(s)]);
  });

  it('stand the players\' own reading at the TV\'s zoom in the first frame after the GM zooms', () => {
    const s = mapWithHero();
    s.store.getState().setMeasureTool({ mode: 'circle' });
    s.pointer('pointerdown', cell(3, 1).x, cell(3, 1).y);
    s.pointer('pointermove', cell(6, 1).x, cell(6, 1).y);
    vi.advanceTimersByTime(MEASURE_MOTION.enter.ms + 50);
    const heroOnly = { playersSeeInFrame: () => (id: string): boolean => id === 'hero' };
    zoomTo(s, 0.25);
    const frames = [0, 1].map(() => inFrame(s, () => labelsShown(s), TV_SCALE, heroOnly));
    const gm = labelsShown(s);
    // The GM's label counts both tokens; the players' counts the hero alone, and stands in its place.
    expect(Object.keys(frames[0]!)).toHaveLength(1);
    expect(Object.keys(frames[0]!)).not.toEqual(Object.keys(gm));
    expect(frames).toEqual([frames[1], { [Object.keys(frames[0]!)[0]!]: labelScale(GRID, TV_SCALE) }]);
    // After the frames the players' reading stands at the GM's zoom again, ready for the peek or session view
    expect(labelsShown(s, true)[Object.keys(frames[0]!)[0]!]).toBe(labelScale(GRID, 0.25));
  });
});
