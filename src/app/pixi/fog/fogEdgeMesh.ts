import { GlProgram, Mesh, MeshGeometry, Rectangle, Shader, Texture, UniformGroup, type Container, type Sprite, type TextureSource } from 'pixi.js';
import { destroyTree } from '../utils/destroyTree';
import { CRACKLE_FRAGMENT, CRACKLE_VERTEX, FADE_FRAGMENT } from './fogEdgeGlsl';
import type { FogGmLookFilter } from './fogGmLookFilter';
import { fogEdgeBlur, type FogEdge } from '../../fog/fogEdge';

/** Each octave's cell size against the edge's blur, and the least it has, in world pixels. */
const CELLS_PER_EDGE = [1.1, 0.36, 0.12] as const;
const MIN_CELLS = [16, 5, 2] as const;

/**
 * The noise's cell sizes in world pixels for an edge blurred by `blurPx` (`fogEdgeBlur`): the cracks
 * grow with the edge, so a wide one breaks into cracks of its size, not into grit.
 */
export function crackleCells(blurPx: number): [number, number, number] {
  return [0, 1, 2].map((i) => Math.max(MIN_CELLS[i]!, CELLS_PER_EDGE[i]! * blurPx)) as [number, number, number];
}

let program: GlProgram | null = null;
let fadeProgram: GlProgram | null = null;

/** The picture a fade of the fog comes from. */
export interface FogBefore {
  readonly source: TextureSource;
  /** Where it lies on the fog's sprite: left, top, width and height as shares of the sprite's. */
  readonly rect: readonly [number, number, number, number];
  /** Whether its edge is cut like the fog's; a mix of two pictures has none to cut. */
  readonly cut: boolean;
}

/** A picture the fog shows in place of its colour, laid on the map. */
export interface FogMeshArt {
  readonly source: TextureSource;
  /** Where one picture lies on the map, in world pixels: left, top, width and height; read at every render. */
  readonly rect: () => readonly [number, number, number, number];
}

/**
 * A sprite's opacity as PIXI's batcher draws it, in 8 bits: the mesh that stands in for a
 * hard-edged sprite during a fade must draw fog nothing changed exactly as that sprite does.
 */
const batchedOpacity = (opacity: number): number => ((opacity * 255) | 0) / 255;

/**
 * The edge of one fog sprite, drawn in its place by a mesh with the edge's shader, never through a
 * filter: a filter's own passes over the screen cost about 7 ms a render at 4K on an Iris
 * Xe. The one filter it takes is the GM's look of hidden ground (`setGmLook`), a single pass that
 * runs only while the fog is see-through. The sprite stays what the fog code shows, hides and fills; it only draws nothing
 * (`renderable`), and the mesh, beside it in its parent, takes its place, texture, visibility and
 * opacity at every render, before PIXI decides what to draw (`onRender`).
 */
export class FogEdgeMesh {
  private readonly group = new UniformGroup({
    uSpriteRect: { value: new Float32Array(4), type: 'vec4<f32>' },
    uCells: { value: new Float32Array(3), type: 'vec3<f32>' },
    uOpacity: { value: 1, type: 'f32' },
    uCrackle: { value: 0, type: 'f32' },
    uMix: { value: 1, type: 'f32' },
    uBeforeCrackle: { value: 0, type: 'f32' },
    uBeforeRect: { value: new Float32Array([0, 0, 1, 1]), type: 'vec4<f32>' },
    uArtRect: { value: new Float32Array([0, 0, 1, 1]), type: 'vec4<f32>' },
    uArtOn: { value: 0, type: 'f32' },
  });
  private readonly shader = new Shader({
    glProgram: program ??= GlProgram.from({ vertex: CRACKLE_VERTEX, fragment: CRACKLE_FRAGMENT, name: 'atlas-fog-edge' }),
    resources: { crackle: this.group, uFog: Texture.EMPTY.source, uArt: Texture.EMPTY.source },
  });
  /** Draws the fog while it fades from another picture; made with the first fade. */
  private fadeShader: Shader | null = null;
  /** The picture a fade comes from; null while none runs. */
  private before: FogBefore | null = null;
  /** Whether the edge is hard: the mesh then stands in for a sprite PIXI would draw itself. */
  private hard = false;
  /** The picture the fog shows; null for its own colour. */
  private art: FogMeshArt | null = null;
  /** Draws hidden ground in the GM's look where the fog is see-through; null draws the fog's colour. */
  private gmLook: FogGmLookFilter | null = null;
  /** Whether the renderer offers the look the picture beneath now (`setGmLook`). */
  private lookReads: () => boolean = () => false;
  /** Where the look's filter reads the screen: the sprite's rectangle, which the mesh's own geometry is not. */
  private readonly lookArea = new Rectangle();
  private readonly mesh = new Mesh({
    geometry: new MeshGeometry({ positions: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), indices: new Uint32Array([0, 1, 2, 0, 2, 3]) }),
    shader: this.shader,
    eventMode: 'none',
    label: 'fog-edge',
  });

  /** Draws `sprite` with this edge; the sprite must be in its parent already. */
  constructor(private readonly sprite: Sprite, edge: FogEdge) {
    this.setEdge(edge);
    sprite.renderable = false;
    this.mesh.onRender = () => this.follow();
    this.follow();
    sprite.parent?.addChildAt(this.mesh, sprite.parent.getChildIndex(sprite) + 1);
  }

  /** The edge's look, and its width in world pixels, which the cracks' sizes follow. */
  setEdge({ style, width }: FogEdge): void {
    this.hard = width <= 0;
    (this.group.uniforms.uCells as Float32Array).set(crackleCells(fogEdgeBlur(width)));
    this.group.uniforms.uCrackle = style === 'crackle' && !this.hard ? 1 : 0;
    this.group.update();
  }

  /**
   * Fades from the picture `before` to the sprite's, as far as `setMix` says. Null ends the fade:
   * the sprite's picture alone is drawn.
   */
  fadeFrom(before: FogBefore | null): void {
    this.before = before;
    if (before) {
      this.fadeShader ??= new Shader({
        glProgram: fadeProgram ??= GlProgram.from({ vertex: CRACKLE_VERTEX, fragment: FADE_FRAGMENT, name: 'atlas-fog-fade' }),
        resources: { crackle: this.group, uFog: Texture.EMPTY.source, uBefore: Texture.EMPTY.source, uArt: this.art?.source ?? Texture.EMPTY.source },
      });
      this.fadeShader.resources.uBefore = before.source;
      (this.group.uniforms.uBeforeRect as Float32Array).set(before.rect);
      this.group.update();
    } else if (this.fadeShader) {
      // The picture it came from is destroyed once the fade has ended
      this.fadeShader.resources.uBefore = Texture.EMPTY.source;
    }
    const shown = before && this.fadeShader ? this.fadeShader : this.shader;
    // The shader that rests lets go of the fog's texture: a fade's end destroys the one it began on
    const resting = shown === this.shader ? this.fadeShader : this.shader;
    if (resting) resting.resources.uFog = Texture.EMPTY.source;
    this.mesh.shader = shown;
  }

  /**
   * Lets go of the fog's texture, which is about to be destroyed (its canvas takes another size):
   * a shader must not name a destroyed one. The next render takes the sprite's texture again.
   */
  releaseFog(): void {
    this.shader.resources.uFog = Texture.EMPTY.source;
    if (this.fadeShader) this.fadeShader.resources.uFog = Texture.EMPTY.source;
  }

  /** The picture the fog shows from the next render on; null for the canvas's own colour. */
  setArt(art: FogMeshArt | null): void {
    this.art = art;
    // At once: the picture a shader names may be destroyed before the next render
    const source = art?.source ?? Texture.EMPTY.source;
    this.shader.resources.uArt = source;
    if (this.fadeShader) this.fadeShader.resources.uArt = source;
  }

  /**
   * Draws ground the fog hides in the GM's look wherever the fog is see-through (the GM's view);
   * where it is opaque (the players' picture, the GM's fog at full opacity) the filter rests and the
   * fog is drawn as without it, as it is where the renderer cannot offer the picture beneath (`reads`,
   * asked at every render). Null draws the fog's colour at any opacity.
   */
  setGmLook(filter: FogGmLookFilter | null, reads: () => boolean = () => true): void {
    this.lookReads = reads;
    if (filter === this.gmLook) return;
    this.gmLook = filter;
    this.mesh.filters = filter ? [filter] : null;
    if (filter) this.mesh.filterArea = this.lookArea;
  }

  /** How far a fade has come: 0 shows the picture before, 1 the sprite's. */
  setMix(mix: number): void {
    this.group.uniforms.uMix = mix;
    this.group.update();
  }

  /** The sprite as it is drawn this render: its place, texture, visibility and opacity, its parents' too. */
  private follow(): void {
    const { sprite, mesh } = this;
    mesh.visible = sprite.visible;
    // Fog that is not shown draws nothing: a scene without fog does no more work than before
    if (!sprite.visible) return;
    if (mesh.zIndex !== sprite.zIndex) mesh.zIndex = sprite.zIndex;
    const { uniforms } = this.group;
    (uniforms.uSpriteRect as Float32Array).set([sprite.x, sprite.y, sprite.width, sprite.height]);
    // The mesh's own alpha stays 1: the shader applies the sprite's and its parents' after the cut
    let opacity = 1;
    for (let node: Container | null = sprite; node; node = node.parent) opacity *= node.alpha;
    uniforms.uOpacity = this.hard ? batchedOpacity(opacity) : opacity;
    if (this.gmLook) {
      // Only an opaque fog draws as without the look: the players' picture must never show what it hides
      const look = opacity < 1 && this.lookReads();
      this.gmLook.enabled = look;
      if (look) {
        this.gmLook.strength = opacity;
        uniforms.uOpacity = 1;
        this.lookArea.x = sprite.x;
        this.lookArea.y = sprite.y;
        this.lookArea.width = sprite.width;
        this.lookArea.height = sprite.height;
      }
    }
    uniforms.uBeforeCrackle = this.before?.cut ? uniforms.uCrackle : 0;
    const shader = this.before && this.fadeShader ? this.fadeShader : this.shader;
    shader.resources.uFog = sprite.texture.source;
    uniforms.uArtOn = this.art ? 1 : 0;
    if (this.art) (uniforms.uArtRect as Float32Array).set(this.art.rect());
    this.group.update();
  }

  destroy(): void {
    if (!this.sprite.destroyed) this.sprite.renderable = true;
    // A mesh lets go of its geometry without destroying it, which would keep its buffers on the GPU
    const { geometry } = this.mesh;
    destroyTree(this.mesh);
    geometry.destroy();
    this.shader.destroy();
    this.fadeShader?.destroy();
  }
}
