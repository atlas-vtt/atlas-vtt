import '../setup/obsidianDom';
import { Container, RenderTexture, type WebGLRenderer } from 'pixi.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { axialToPixel, createHexLayout, hexCircumradius, pixelToAxial, type HexGridType, type Point } from '../../src/app/grid/hexGeometry';
import { GridMesh } from '../../src/app/grid/shader/GridMesh';
import { createTestRenderer, readRgba } from '../../src/app/pixi/lighting/engine/__tests__/gpuTestUtils';

const SIZE = 256;
const CELL = 61.7;
const OFFSET = { x: 9.3, y: 21.1 };
const LINE_WIDTH = 2;
const WORLD = 62_000;

/**
 * The grid shader measures every pixel's distance to the hex lattice in float map units: far from the
 * map's origin a float holds fewer fractional bits, and the lines must still lie where the grid math puts
 * them. A pointy-top grid's vertical sides tell x, a flat-top grid's horizontal sides y; each line's
 * centre is the alpha-weighted mean of the pixels across it, and the same measure near the origin holds
 * the method to account.
 */
describe('a hex grid far from the map\'s origin', () => {
  let renderer: WebGLRenderer;

  beforeAll(async () => {
    renderer = await createTestRenderer(SIZE);
  });

  afterAll(() => {
    renderer.destroy();
  });

  /** Alpha of each pixel of the grid drawn at zoom 1 with the world point `corner` at the picture's top left. */
  function draw(type: HexGridType, corner: Point): Uint8ClampedArray {
    const mesh = new GridMesh({ minX: 0, minY: 0, maxX: WORLD, maxY: WORLD }, {
      kind: type, cell: CELL, offsetX: OFFSET.x, offsetY: OFFSET.y, lineType: 'solid', lineWidth: LINE_WIDTH, markerArm: 0, color: 0xffffff, alpha: 1,
    });
    const root = new Container();
    mesh.view.position.set(-corner.x, -corner.y);
    root.addChild(mesh.view);
    const target = RenderTexture.create({ width: SIZE, height: SIZE });
    renderer.render({ container: root, target, clear: true, clearColor: [0, 0, 0, 0] });
    const pixels = readRgba(renderer, target);
    target.destroy(true);
    mesh.destroy();
    root.destroy();
    return pixels;
  }

  /**
   * How far the drawn sides of the hex nearest `near` lie from where the grid math puts them, in pixels:
   * the two sides across the axis the grid type's straight sides cross, each measured on the pixel rows
   * (or columns) through the middle of the side.
   */
  function sideErrors(type: HexGridType, near: Point): number[] {
    const layout = createHexLayout(type, CELL, OFFSET.x, OFFSET.y);
    const centre = axialToPixel(layout, pixelToAxial(layout, near));
    const corner = { x: centre.x - SIZE / 2 + 0.37, y: centre.y - SIZE / 2 + 0.71 };
    const alpha = draw(type, corner);
    // Pointy tops have vertical sides, measured along x; flat tops horizontal ones, along y.
    const alongX = type === 'hex-vertical';
    const at = (across: number, along: number): number => alpha[((alongX ? along : across) * SIZE + (alongX ? across : along)) * 4 + 3]!;
    const origin = alongX ? corner.x : corner.y;
    const middle = alongX ? centre.y - corner.y : centre.x - corner.x;
    const halfSide = hexCircumradius(CELL) / 4;
    const errors: number[] = [];
    for (const side of [-1, 1]) {
      const expected = (alongX ? centre.x : centre.y) + (side * CELL) / 2;
      for (let along = Math.ceil(middle - halfSide); along <= Math.floor(middle + halfSide); along++) {
        let weight = 0;
        let sum = 0;
        for (let across = Math.floor(expected - origin - CELL / 4); across <= Math.ceil(expected - origin + CELL / 4); across++) {
          const a = at(across, along);
          weight += a;
          sum += a * (origin + across + 0.5);
        }
        expect(weight).toBeGreaterThan(LINE_WIDTH * 255 * 0.9);
        errors.push(Math.abs(sum / weight - expected));
      }
    }
    return errors;
  }

  it.each(['hex-vertical', 'hex-horizontal'] as const)('draws the %s lines where the grid math puts them near the origin, within a tenth of a pixel', (type) => {
    expect(Math.max(...sideErrors(type, { x: 600, y: 700 }))).toBeLessThan(0.1);
  });

  it.each(['hex-vertical', 'hex-horizontal'] as const)('draws the %s lines where the grid math puts them 60,000 pixels from the origin, within a tenth of a pixel', (type) => {
    expect(Math.max(...sideErrors(type, { x: 60_000, y: 60_000 }))).toBeLessThan(0.1);
  });
});
