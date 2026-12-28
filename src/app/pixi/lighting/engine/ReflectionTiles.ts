import { Buffer, BufferUsage, Container, Geometry, Mesh, UniformGroup, type Renderer, type RenderTexture, type Shader } from 'pixi.js';
import { REFLECTION } from '../../../lighting/lightingConstants';
import type { Rect } from '../../../lighting/segments';
import type { ReflectionPart } from '../../../vision/reflectedLight';
import type { MapBounds } from '../../../vision/visibility';
import { destroyTree } from '../../utils/destroyTree';
import type { CapsuleField } from './CapsuleField';
import { ENGINE_SHADERS } from './engineShaders';
import { createPlaceholder, createQuad, createShader, createTarget, destroyQuad, quadGeometry, renderInto, type Quad } from './gpu';
import { REFLECTION_BLUR_TEXELS } from './reflectionShader';
import type { EngineLight } from './types';

/** A light's reflected light over its own rectangle, on the light map's texel grid: the share of `REFLECTION.level` each texel gets. */
export interface ReflectionTile {
  rect: Rect;
  texture: RenderTexture;
  /** Active texels [width, height] inside a grow-only `texture`. */
  texels?: readonly [number, number];
}

interface Entry {
  parts: readonly ReflectionPart[];
  field: CapsuleField;
  tile: ReflectionTile | null;
}

/**
 * One reflection tile per light that reflects (`EngineLight.reflection`, the rule's own parts),
 * drawn anew only when its parts are other ones (the light moved or changed, or walls did, which
 * the rule traces again) or the wall field is another. Each tile is one draw of every part's
 * polygon as a fan, max-blended (`reflectionShader.ts`), over the bounds of those polygons alone,
 * reusing its target, blur scratch and fan buffers across moves so drags allocate nothing.
 */
export class ReflectionTiles {
  private readonly entries = new Map<string, Entry>();
  private readonly uniforms = new UniformGroup({
    uReflectRect: { value: new Float32Array(4), type: 'vec4<f32>' },
  });
  // `max` blending applies only to a mesh below the render root, so the mesh is drawn from here.
  private readonly scene = new Container();
  private shader: { field: CapsuleField; shader: Shader } | null = null;
  private readonly fanPos = new Buffer({ data: new Float32Array(0), usage: BufferUsage.VERTEX | BufferUsage.COPY_DST, shrinkToFit: false });
  private readonly fanInfo = new Buffer({ data: new Float32Array(0), usage: BufferUsage.VERTEX | BufferUsage.COPY_DST, shrinkToFit: false });
  private readonly fanIdx = new Buffer({ data: new Uint32Array(0), usage: BufferUsage.INDEX | BufferUsage.COPY_DST, shrinkToFit: false });
  private readonly fanGeo = new Geometry({
    attributes: {
      aPosition: { buffer: this.fanPos, format: 'float32x2' },
      aPart: { buffer: this.fanInfo, format: 'float32x4' },
    },
    indexBuffer: this.fanIdx,
  });
  private fanMesh: Mesh<Geometry, Shader> | null = null;
  private readonly blurUniforms = new UniformGroup({
    uReflectRect: { value: new Float32Array(4), type: 'vec4<f32>' },
    uStep: { value: new Float32Array([1, 0]), type: 'vec2<f32>' },
    uRadius: { value: 1, type: 'f32' },
    uTexel: { value: 1, type: 'f32' },
    uExtent: { value: new Float32Array([1, 1]), type: 'vec2<f32>' },
    uTexels: { value: new Float32Array(2), type: 'vec2<f32>' },
  });
  private blur: { field: CapsuleField; mesh: Mesh<Geometry, Shader> } | null = null;
  private scratch: RenderTexture | null = null;
  private readonly quad: Quad = createQuad();
  private readonly quadGeometry: Geometry = quadGeometry(this.quad);
  /** Bound as the blur's source between draws, so the program never keeps a tile. */
  private readonly placeholder: RenderTexture = createPlaceholder();

  constructor(private readonly renderer: Renderer, private readonly bounds: MapBounds, private readonly texel: number) {
    this.blurUniforms.uniforms.uTexel = texel;
  }

  get(key: string): ReflectionTile | undefined {
    return this.entries.get(key)?.tile ?? undefined;
  }

  /** Brings the tiles up to `lights` (a darkness has none); true when one was drawn or dropped. */
  sync(lights: readonly EngineLight[], field: CapsuleField): boolean {
    let changed = false;
    const reflecting = new Map(lights.flatMap((light) => (light.reflection?.length && !light.darkness ? [[light.key, light.reflection] as const] : [])));
    for (const [key, entry] of this.entries) {
      if (reflecting.has(key)) continue;
      entry.tile?.texture.destroy(true);
      this.entries.delete(key);
      changed = true;
    }
    for (const [key, parts] of reflecting) {
      const entry = this.entries.get(key);
      if (entry && entry.parts === parts && entry.field === field) continue;
      const reuse = entry?.tile?.texture ?? null;
      const tile = this.draw(parts, field, reuse);
      if (reuse && tile?.texture !== reuse) reuse.destroy(true);
      this.entries.set(key, { parts, field, tile });
      changed = true;
    }
    if (this.entries.size === 0 && this.scratch) {
      this.scratch.destroy(true);
      this.scratch = null;
    }
    return changed;
  }

  destroy(): void {
    for (const entry of this.entries.values()) entry.tile?.texture.destroy(true);
    this.entries.clear();
    this.scratch?.destroy(true);
    this.scratch = null;
    this.fanMesh?.destroy();
    this.fanGeo.destroy(true);
    this.shader?.shader.destroy();
    this.blur?.mesh.shader?.destroy();
    this.blur?.mesh.destroy();
    destroyTree(this.scene);
    this.quadGeometry.destroy();
    destroyQuad(this.quad);
    this.placeholder.destroy(true);
  }

  private draw(parts: readonly ReflectionPart[], field: CapsuleField, reuse: RenderTexture | null): ReflectionTile | null {
    const rect = this.rectOf(parts);
    if (!rect) return null;
    const w = Math.max(1, Math.ceil(rect[2] / this.texel));
    const h = Math.max(1, Math.ceil(rect[3] / this.texel));
    const texture = this.targetFor(reuse, w, h);
    const active: Rect = [rect[0], rect[1], w * this.texel, h * this.texel];
    const full: Rect = [rect[0], rect[1], texture.source.pixelWidth * this.texel, texture.source.pixelHeight * this.texel];
    this.uniforms.uniforms.uReflectRect.set(full);
    const { positions, info, indices } = fillReflectionFans(parts);
    this.fanPos.data = positions;
    this.fanInfo.data = info;
    this.fanIdx.data = indices;
    const shader = this.shaderFor(field);
    if (!this.fanMesh) {
      this.fanMesh = new Mesh({ geometry: this.fanGeo, shader });
      this.fanMesh.blendMode = 'max';
      this.scene.addChild(this.fanMesh);
    } else if (this.fanMesh.shader !== shader) {
      this.fanMesh.shader = shader;
    }
    renderInto(this.renderer, this.scene, texture, [0, 0, 0, 0]);
    this.melt(texture, active, w, h, field, Math.max(...parts.map((part) => part.reach)));
    return { rect: active, texture, texels: [w, h] };
  }

  /** Grow-only reflection target of at least `w` × `h` texels. */
  private targetFor(current: RenderTexture | null, w: number, h: number): RenderTexture {
    const s = current?.source;
    if (current && s && s.pixelWidth >= w && s.pixelHeight >= h) return current;
    return createTarget(Math.max(w, s?.pixelWidth ?? 0), Math.max(h, s?.pixelHeight ?? 0), 'r8unorm', 'nearest');
  }

  /** Blurs `texture` across, into a grow-only scratch target, and back down (`reflectionBlurFragment`). */
  private melt(texture: RenderTexture, rect: Rect, w: number, h: number, field: CapsuleField, reach: number): void {
    const radius = Math.min(REFLECTION_BLUR_TEXELS, (REFLECTION.blur * reach) / this.texel);
    if (radius < 1) return;
    const scratch = this.scratchFor(w, h);
    const mesh = this.blurMesh(field);
    const u = this.blurUniforms.uniforms;
    u.uReflectRect.set(rect);
    u.uRadius = radius;
    u.uTexels.set([w, h]);
    for (const [from, to, step] of [[texture, scratch, [1, 0]], [scratch, texture, [0, 1]]] as const) {
      u.uStep.set(step);
      u.uExtent.set([w / to.source.pixelWidth, h / to.source.pixelHeight]);
      mesh.shader!.resources.uSource = from.source;
      renderInto(this.renderer, mesh, to);
    }
    mesh.shader!.resources.uSource = this.placeholder.source;
  }

  private scratchFor(w: number, h: number): RenderTexture {
    const s = this.scratch?.source;
    if (this.scratch && s && s.pixelWidth >= w && s.pixelHeight >= h) return this.scratch;
    const grown = createTarget(Math.max(w, s?.pixelWidth ?? 0), Math.max(h, s?.pixelHeight ?? 0), 'r8unorm', 'nearest');
    this.scratch?.destroy(true);
    this.scratch = grown;
    return grown;
  }

  private blurMesh(field: CapsuleField): Mesh<Geometry, Shader> {
    if (this.blur?.field !== field) {
      this.blur?.mesh.shader?.destroy();
      this.blur?.mesh.destroy();
      const shader = createShader(ENGINE_SHADERS.reflectionBlur, { blurUniforms: this.blurUniforms, uSource: this.placeholder.source, ...field.resourcesAs('uField') });
      this.blur = { field, mesh: new Mesh({ geometry: this.quadGeometry, shader }) };
    }
    return this.blur.mesh;
  }

  private shaderFor(field: CapsuleField): Shader {
    if (this.shader?.field !== field) {
      this.shader?.shader.destroy();
      this.shader = { field, shader: createShader(ENGINE_SHADERS.reflection, { reflectionUniforms: this.uniforms, ...field.resourcesAs('uField') }) };
    }
    return this.shader.shader;
  }

  /** The bounds of every part's polygon, grown to the texel grid and clipped to the map; null if empty. */
  private rectOf(parts: readonly ReflectionPart[]): Rect | null {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const { polygon } of parts) {
      for (const { x, y } of polygon) {
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x);
        y1 = Math.max(y1, y);
      }
    }
    const { texel } = this;
    const width = Math.ceil(this.bounds.width / texel) * texel, height = Math.ceil(this.bounds.height / texel) * texel;
    const left = Math.max(0, Math.floor(x0 / texel) * texel), top = Math.max(0, Math.floor(y0 / texel) * texel);
    const right = Math.min(width, Math.ceil(x1 / texel) * texel), bottom = Math.min(height, Math.ceil(y1 / texel) * texel);
    return right > left && bottom > top ? [left, top, right - left, bottom - top] : null;
  }
}

function fillReflectionFans(parts: readonly ReflectionPart[]): { positions: Float32Array; info: Float32Array; indices: Uint32Array } {
  let corners = 0, triangles = 0;
  for (const part of parts) {
    corners += part.polygon.length + 1;
    triangles += part.polygon.length;
  }
  const positions = new Float32Array(corners * 2);
  const info = new Float32Array(corners * 4);
  const indices = new Uint32Array(triangles * 3);
  let base = 0, index = 0;
  for (const { origin, reach, strength, polygon } of parts) {
    const n = polygon.length;
    for (let i = 0; i <= n; i++) {
      const p = i === 0 ? origin : polygon[i - 1]!;
      const v = base + i;
      positions[v * 2] = p.x;
      positions[v * 2 + 1] = p.y;
      info[v * 4] = origin.x;
      info[v * 4 + 1] = origin.y;
      info[v * 4 + 2] = reach;
      info[v * 4 + 3] = strength;
    }
    for (let i = 1; i <= n; i++) {
      indices[index++] = base;
      indices[index++] = base + i;
      indices[index++] = base + (i % n) + 1;
    }
    base += n + 1;
  }
  return { positions, info, indices };
}

/** Every part's polygon as a triangle fan from its point, which each corner carries with the part's reach and strength (`aPart`, read by `reflectionVertex`). */
export function reflectionFans(parts: readonly ReflectionPart[]): Geometry {
  const { positions, info, indices } = fillReflectionFans(parts);
  return new Geometry({
    attributes: {
      aPosition: { buffer: new Buffer({ data: positions, usage: BufferUsage.VERTEX }), format: 'float32x2' },
      aPart: { buffer: new Buffer({ data: info, usage: BufferUsage.VERTEX }), format: 'float32x4' },
    },
    indexBuffer: new Buffer({ data: indices, usage: BufferUsage.INDEX }),
  });
}
