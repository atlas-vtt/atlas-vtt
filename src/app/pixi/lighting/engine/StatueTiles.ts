import { Buffer, BufferUsage, Container, Geometry, Mesh, UniformGroup, type Renderer, type RenderTexture, type Shader } from 'pixi.js';
import { FIELD_MAX } from '../../../lighting/lightingConstants';
import { wallNearRect, type Rect } from '../../../lighting/segments';
import { statuesOf, type Statue } from '../../../lighting/statueWalls';
import type { Point } from '../../../types/visionTypes';
import type { WallSegment } from '../../../types/wallTypes';
import { blocksFrom } from '../../../vision/wallReach';
import { destroyTree } from '../../utils/destroyTree';
import type { CapsuleField } from './CapsuleField';
import { ENGINE_SHADERS } from './engineShaders';
import { createPlaceholder, createShader, renderInto } from './gpu';
import type { TileJob } from './TileTracer';

/** The walls of `oneWay` near `rect` that a light placed at `at` is traced against: all of a statue's, whichever side the light is on (`StatueTiles`), and of the others those that stop it from there. */
export function oneWayWallsStopping(at: Point, oneWay: readonly WallSegment[], rect: Rect): { walls: WallSegment[]; statues: Statue[] } {
  const near = (wall: WallSegment): boolean => wallNearRect(wall, rect, FIELD_MAX);
  const statues = statuesOf(oneWay).filter((statue) => statue.walls.some(near));
  const solid = new Set(statues.flatMap((statue) => statue.walls));
  return { walls: oneWay.filter((wall) => solid.has(wall) || (near(wall) && blocksFrom(wall, at, 'light'))), statues };
}

/**
 * Lights the inside of statues (`statuesOf`) in a light's finished tile. The tile is traced with
 * every wall of a statue as solid, which is exact outside it: what enters a closed outline meets
 * a wall on its way out, whichever point of the flame it comes from. Which of its walls let the
 * light in is thus never asked of the light's middle, where the answer flips for the whole flame
 * at once as the light passes a wall's line and every soft shadow edge jumps. The inside, which
 * that trace leaves dark, takes the light of the floor in front of it (`statueFragment`).
 */
// ponytail: another one-way wall lying on a statue's own wall counts as the statue's; give such walls a field of their own if that ever shows.
export class StatueTiles {
  private readonly uniforms = new UniformGroup({
    uTileRect: { value: new Float32Array(4), type: 'vec4<f32>' },
    uLight: { value: new Float32Array(2), type: 'vec2<f32>' },
    uTexel: { value: 1, type: 'f32' },
    uTexels: { value: new Float32Array(2), type: 'vec2<f32>' },
    uHasOneWay: { value: 1, type: 'f32' },
  });
  /** `max` blending applies only to a mesh below the render root. */
  private readonly scene = new Container();
  private readonly placeholder: RenderTexture = createPlaceholder();
  /** Made with the first statue: no scene without one compiles or binds it. */
  private shader: Shader | null = null;

  constructor(private readonly renderer: Renderer, private readonly field: CapsuleField) {}

  /** `job` is done, its raw target still its own and `oneWay` the field with the walls of `statues`. */
  light(job: TileJob, statues: readonly Statue[]): void {
    const { oneWay, raw, tile, rect, at, width, height } = job;
    if (statues.length === 0 || !oneWay || !raw) return;
    const { texel } = this.field;
    // The tile may cover only the corner of a larger target; the triangles are placed on the whole of it.
    const { pixelWidth, pixelHeight } = tile.source;
    const u = this.uniforms.uniforms;
    u.uTileRect.set([rect[0], rect[1], pixelWidth * texel, pixelHeight * texel]);
    u.uLight.set(at);
    u.uTexel = texel;
    u.uTexels.set([width, height]);
    this.uniforms.update();
    const bound = { ...this.field.resources(), ...oneWay.resources(), uRaw: raw.source };
    this.shader ??= createShader(ENGINE_SHADERS.statueTile, { statueUniforms: this.uniforms, ...bound });
    Object.assign(this.shader.resources, bound);
    const geometry = trianglesOf(statues);
    const mesh = new Mesh({ geometry, shader: this.shader });
    mesh.blendMode = 'max';
    this.scene.addChild(mesh);
    try {
      renderInto(this.renderer, this.scene, tile);
    } finally {
      this.scene.removeChild(mesh);
      mesh.destroy();
      geometry.destroy(true);
      // The raw target and the light's field go before the shader does.
      Object.assign(this.shader.resources, { uRaw: this.placeholder.source, uOneWay: this.placeholder.source });
    }
  }

  destroy(): void {
    destroyTree(this.scene);
    this.shader?.destroy();
    this.placeholder.destroy(true);
  }
}

function trianglesOf(statues: readonly Statue[]): Geometry {
  const positions = statues.flatMap(({ inside }) => inside.flatMap((piece) => piece.slice(2).flatMap((corner, i) => [piece[0]!, piece[i + 1]!, corner].flatMap(({ x, y }) => [x, y]))));
  return new Geometry({ attributes: { aPosition: { buffer: new Buffer({ data: new Float32Array(positions), usage: BufferUsage.VERTEX }), format: 'float32x2' } } });
}
