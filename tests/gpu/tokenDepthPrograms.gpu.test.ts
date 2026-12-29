import { CanvasSource, Mesh, Texture, type GlProgram, type MeshGeometry, type Shader } from 'pixi.js';
import { afterEach, beforeAll, expect, it } from 'vitest';
import { depthPart, type DepthParts } from '../../src/app/pixi/token-renderer/look/depth/depthPart';
import { lightTokens, shadeTokens } from '../../src/app/pixi/token-renderer/look/depth/sceneLights';
import { destroyPart, type DrawnPart } from '../../src/app/pixi/token-renderer/look/lookParts';
import { DepthView, isGreen, isRed } from '../helpers/depthView';

const view = new DepthView();
const box = { x: -100, y: -100, width: 200, height: 200 };
const parts: DrawnPart[] = [];
const textures: Texture[] = [];

beforeAll(() => view.init());
afterEach(() => {
  for (const part of parts.splice(0)) destroyPart(part);
  for (const texture of textures.splice(0)) texture.destroy(true);
  lightTokens(view.tokens, null);
  shadeTokens(view.tokens, 'fine');
});

function picture(art: boolean): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 200;
  const context = canvas.getContext('2d')!;
  context.fillStyle = art ? '#00ff00' : '#ff0000';
  context.fillRect(0, 0, 200, 200);
  if (!art) context.clearRect(25, 25, 150, 150);
  const texture = new Texture({ source: new CanvasSource({ resource: canvas, autoGenerateMipmaps: true }) });
  textures.push(texture);
  return texture;
}

/** A token of those pictures, and the shader of its body, the last mesh it is drawn by. */
function token(moves: boolean, ringMoves: boolean, back: DepthParts['back'] = null): Shader {
  const ring: DepthParts['ring'] = {
    texture: picture(false), box, tint: 0xffffff, moves: ringMoves, relief: null,
    rim: { x: 0, y: 0, radius: 75, meets: 75 }, clear: false,
  };
  const part = depthPart({ radius: 100, art: { texture: picture(true), box }, moves, back, ring, clip: { radius: 80 }, shape: null, over: null });
  parts.push(part);
  view.tokens.addChild(part.view);
  const last = part.view.children.at(-1);
  const mesh: Mesh<MeshGeometry, Shader> | null = last instanceof Mesh ? last : null;
  if (!mesh?.shader) throw new Error('Missing depth shader');
  return mesh.shader;
}

it('shares a program for precomputed outlines and keeps live sampling when either picture moves', () => {
  const draw = (moves: boolean, ringMoves: boolean): GlProgram => {
    const shader = token(moves, ringMoves);
    const pixel = view.at(400, 400);
    expect(isGreen(pixel(0, 0))).toBe(true);
    expect(isRed(pixel(90, 0))).toBe(true);
    parts.at(-1)!.view.visible = false;
    return shader.glProgram;
  };
  const still = draw(false, false);
  const live = draw(true, false);
  expect(still).not.toBe(live);
  expect(draw(false, true)).toBe(live);
  expect(draw(false, false)).toBe(still);
});

it('uses the single shadow program at Medium and Low, switching back to High on the same token', () => {
  const shader = token(false, false);
  const draw = (level: 'fine' | 'medium' | 'coarse'): GlProgram => {
    shadeTokens(view.tokens, level);
    const pixel = view.at(500, 300, { resolution: 2 });
    expect(isGreen(pixel(0, 0))).toBe(true);
    expect(isRed(pixel(90, 0))).toBe(true);
    return shader.glProgram;
  };
  const full = draw('fine');
  const one = draw('medium');
  expect(one).not.toBe(full);
  expect(draw('coarse')).toBe(one);
  expect(draw('fine')).toBe(full);
});

it('lets the map through a token half seen through as evenly as if it were one picture, with no shade of its own beneath', () => {
  token(false, false);
  const { view: drawn } = parts.at(-1)!;
  const whole = view.at(500, 300);
  // Faded itself, and with all that lies around it, which is drawn as a group of its own.
  for (const faded of [drawn, view.tokens.parent!]) {
    faded.alpha = 0.5;
    const half = view.at(500, 300);
    faded.alpha = 1;
    // On the ring, on the art, and on the shadow beside them, over a white page.
    for (const [dx, dy] of [[90, 0], [-90, 20], [0, 0], [104, 104], [0, 106]] as const) {
      const [solid, thin] = [whole(dx, dy), half(dx, dy)];
      solid.forEach((channel, i) => expect(Math.abs(thin[i]! - (channel + 255) / 2), `${dx},${dy}`).toBeLessThan(3));
    }
  }
});

it('keeps the shade in the middle of a token whose background has a hole there', () => {
  const holed = (hole: boolean | 'corners'): Texture => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 200;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#0000ff';
    if (hole === 'corners') {
      context.arc(100, 100, 82, 0, Math.PI * 2);
      context.fill();
    } else context.fillRect(0, 0, 200, 200);
    if (hole === true) context.clearRect(70, 70, 60, 60);
    const texture = new Texture({ source: new CanvasSource({ resource: canvas }) });
    textures.push(texture);
    return texture;
  };
  const meshes = (hole: boolean | 'corners'): number => {
    token(false, false, { texture: holed(hole), box, tint: 0xffffff, painted: null });
    const shadow = parts.at(-1)!.view.children[0] as Mesh<MeshGeometry, Shader>;
    return shadow.geometry.positions.length;
  };
  // Where the background hides the map, its shadow has a hole as well: as many corners again.
  expect(meshes(false)).toBe(2 * meshes(true));
  // Seen from aside a round one no longer covers all of it.
  expect(meshes('corners')).toBe(meshes(true));
});
