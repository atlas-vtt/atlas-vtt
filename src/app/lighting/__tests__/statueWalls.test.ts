import { describe, expect, it } from 'vitest';
import type { MeasurementSettings } from '../../grid/measurementFormat';
import type { WallSegment } from '../../types/wallTypes';
import type { Point } from '../../types/visionTypes';
import { lightLevelAt } from '../../vision/lightLevels';
import { SceneModelBuilder } from '../../vision/sceneModel';
import { computeVisibility } from '../../vision/visibility';
import { insidePolygon } from '../../vision/polygonIndex';
import { sealedWalls } from '../sealWalls';
import { isStatueWall, statuesOf, statueWalls, withoutStatueBridges } from '../statueWalls';

const MEASUREMENT: MeasurementSettings = { mode: 'metric', unitType: 'feet', unitDistance: 5, ruleDistance: 5, diagonalRule: 'equidistant', rangeBands: [], coneAngle: 90 };
const CORNERS: Point[] = [{ x: 280, y: 180 }, { x: 320, y: 180 }, { x: 320, y: 220 }, { x: 280, y: 220 }];
const outline = (corners: readonly Point[]): WallSegment[] => corners.map((p1, i) => ({ id: `w${i}`, kind: 'wall', type: 'solid', p1, p2: corners[(i + 1) % corners.length]! }));
const asStatue = (walls: WallSegment[]): WallSegment[] => {
  const changes = statueWalls(walls);
  return walls.map((wall) => ({ ...wall, ...changes.get(wall.id) }));
};
const mixed = outline(CORNERS).map((wall, i) => (i % 2 ? { ...wall, p1: wall.p2, p2: wall.p1 } : wall));

describe('statue walls', () => {
  it.each([['clockwise', outline(CORNERS)], ['the other way round', outline([...CORNERS].reverse())], ['wall by wall in either direction', mixed]])('drawn %s, are lit, cast a shadow and are seen past', (_name, drawn) => {
    const walls = asStatue(drawn);
    expect(walls.every(isStatueWall)).toBe(true);
    const lamp = { id: 'lamp', kind: 'light' as const, x: 200, y: 200, emission: { bright: 20, dim: 20, color: '#ffffff', intensity: 1, animation: 'none' as const } };
    // Without the light surfaces reflect, which makes a shadow this small dim.
    const { model } = new SceneModelBuilder({ reflectedLight: false }).update({
      objects: { tokens: {}, walls: Object.fromEntries(walls.map((wall) => [wall.id, wall])), lights: { lamp } },
      lighting: { enabled: true, ambient: 0 },
      grid: { enabled: true, size: 70, offsetX: 0, offsetY: 0, opacity: 1 },
      heldTokens: {},
    }, { width: 600, height: 400 }, () => MEASUREMENT);
    expect([250, 300, 350].map((x) => lightLevelAt({ x, y: 200 }, { ambient: 0 }, model.reaches))).toEqual(['bright', 'bright', 'dark']);
    expect(insidePolygon({ x: 350, y: 200 }, computeVisibility({ x: 200, y: 200 }, 300, model.walls, undefined, 'sight'))).toBe(true);
  });

  it('let light in from their left where they enclose nothing', () => {
    expect([...statueWalls(outline(CORNERS).slice(0, 1)).values()]).toEqual([{ blocks: 'light', direction: 'left' }]);
  });
});

describe('the statues of a scene', () => {
  const statue = asStatue(outline(CORNERS));
  const move = (walls: WallSegment[], id: string, dx: number): WallSegment[] => walls.map((wall) => ({ ...wall, id: `${id}${wall.id}`, p1: { ...wall.p1, x: wall.p1.x + dx }, p2: { ...wall.p2, x: wall.p2.x + dx } }));

  it('are its closed outlines, each with its walls and what they surround', () => {
    const plain = move(outline(CORNERS), 'p', 200);
    const found = statuesOf([...statue, ...move(statue, 'b', 100), ...plain]);
    expect(found.map(({ walls }) => walls.length)).toEqual([4, 4]);
    const pieces = found[0]!.inside;
    expect(pieces.some((piece) => insidePolygon({ x: 300, y: 200 }, [...piece]))).toBe(true);
    expect(pieces.flat().every(({ x, y }) => x >= 279 && x <= 321 && y >= 179 && y <= 221)).toBe(true);
  });

  it('are lit all through where their walls are short, which joints elsewhere are sealed across', () => {
    const post = (cx: number, r: number, n: number): WallSegment[] => outline(Array.from({ length: n }, (_, i) => ({ x: cx + r * Math.cos((i * 2 * Math.PI) / n), y: 200 + r * Math.sin((i * 2 * Math.PI) / n) }))).map((wall) => ({ ...wall, id: `${cx}${wall.id}` }));
    const small = [...asStatue(post(300, 12, 8)), ...asStatue(post(400, 40, 24))];
    const sealed = sealedWalls(small, 2);
    expect(sealed.length).toBeGreaterThan(small.length);
    const walls = withoutStatueBridges(sealed);
    expect(withoutStatueBridges(sealed)).toBe(walls);
    expect(insidePolygon({ x: 303, y: 200 }, computeVisibility({ x: 200, y: 195 }, 400, walls, undefined, 'light'))).toBe(true);
    expect(insidePolygon({ x: 320, y: 200 }, computeVisibility({ x: 200, y: 195 }, 400, walls, undefined, 'light'))).toBe(false);
    // A gap between a statue and a wall beside it is sealed as ever.
    const beside = sealedWalls([...asStatue(outline(CORNERS)), { id: 'room', kind: 'wall', type: 'solid', p1: { x: 330, y: 180 }, p2: { x: 500, y: 180 } }], 2);
    expect(withoutStatueBridges(beside).filter(({ id }) => id.startsWith('seal:'))).toHaveLength(1);
  });

  it('stay the same while other walls change', () => {
    expect(statuesOf([...statue, ...outline(CORNERS)])).toBe(statuesOf(statue));
  });

  it('are none where the outline is open, a wall lets light out, or a wall crosses it', () => {
    expect(statuesOf(statue.slice(1))).toEqual([]);
    expect(statuesOf(statue.map((wall, i) => (i ? wall : { ...wall, direction: wall.direction === 'left' ? 'right' : 'left' })))).toEqual([]);
    expect(statuesOf([...statue, { id: 'x', kind: 'wall', type: 'solid', blocks: 'light', direction: 'left', p1: CORNERS[0]!, p2: CORNERS[2]! }])).toEqual([]);
  });
});
