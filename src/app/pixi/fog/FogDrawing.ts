/**
 * How the fog's sprite is drawn: by PIXI itself where the fog is hard-edged, plain and does not
 * fade and the canvas shows the players' picture, by the edge's mesh in its place where it has an
 * edge, fades, shows a picture or, plain in the GM's view, the GM's look of hidden ground
 * (`FogGmLookFilter`). On a renderer without WebGL the sprite always draws itself, the canvas's
 * blur: every edge soft, no fade, no picture and no look, so the fog is plain and see-through black
 * there and covers exactly what it would.
 */
import type { Application, Renderer, Sprite, TextureSource, WebGLRenderer } from 'pixi.js';
import { HARD_FOG_EDGE, type FogEdge } from '../../fog/fogEdge';
import { requestRender } from '../RenderScheduler';
import { FogEdgeMesh, type FogMeshArt } from './fogEdgeMesh';
import { FogGmLookFilter } from './fogGmLookFilter';
import type { CanvasRect } from './fogChangedRect';

/** A fade of the fog as the drawing follows it (`FogFade`). */
export interface FogDrawingFade {
  /** The picture it comes from; null while none runs. */
  readonly source: TextureSource | null;
  /** Where that picture lies on the canvas, in canvas pixels. */
  readonly rect: CanvasRect | null;
  /** Whether its edge is cut like the fog's. */
  readonly cutsBefore: boolean;
  /** How far it has come: 0 shows the picture before, 1 the fog as it is. */
  readonly mix: number;
}

export class FogDrawing {
  private mesh: FogEdgeMesh | null = null;
  private edge: FogEdge = HARD_FOG_EDGE;
  private art: FogMeshArt | null = null;
  /** Whether the canvas shows the GM's view, where plain fog takes the GM's look. */
  private gmView = false;
  /** Made the first time the GM's look is drawn. */
  private look: FogGmLookFilter | null = null;

  /** `canvas` is the fog canvas's size in pixels, for the place of a fade's picture on it. */
  constructor(
    private readonly sprite: Sprite,
    private readonly app: Application,
    private readonly canvas: () => { readonly width: number; readonly height: number },
  ) {}

  /** How far the edge reaches, in world pixels. */
  get edgeWidth(): number {
    return this.edge.width;
  }

  /**
   * WebGL offers a filter the picture beneath only through the back buffer, which the plugin's
   * renderer always draws through; without it the look's filter would be skipped and the fog drawn
   * opaque, so the GM's fog is the see-through colour instead.
   */
  private readonly readsBeneath = (): boolean => {
    const renderer: Renderer | undefined = this.app.renderer;
    return renderer?.name === 'webgl' && (renderer as WebGLRenderer).backBuffer.useBackBuffer;
  };

  /** Two pictures are mixed, and a picture is drawn, by the mesh's shader, which needs WebGL. */
  canMix(): boolean {
    const renderer: { readonly name?: string } | undefined = this.app.renderer;
    return renderer?.name === 'webgl';
  }

  setEdge(edge: FogEdge): void {
    this.edge = edge;
  }

  /** The picture the fog shows from now on; null for plain fog. Takes effect with the next `follow`. */
  setArt(art: FogMeshArt | null): void {
    this.art = art;
  }

  /** Whether the canvas shows the GM's view now; true where that changed. Takes effect with the next `follow`. */
  setGmView(gmView: boolean): boolean {
    if (gmView === this.gmView) return false;
    this.gmView = gmView;
    return true;
  }

  /** Draws the sprite as its edge, picture, look and fade ask, with the mesh or by itself. */
  follow(fade: FogDrawingFade): void {
    const { source, rect } = fade;
    const gmLook = this.gmView && !this.art;
    if ((this.edge.width > 0 || source || this.art || gmLook) && this.canMix()) {
      if (this.mesh) this.mesh.setEdge(this.edge);
      else this.mesh = new FogEdgeMesh(this.sprite, this.edge);
      const { width, height } = this.canvas();
      this.mesh.fadeFrom(source && rect ? { source, rect: [rect.x / width, rect.y / height, rect.width / width, rect.height / height], cut: fade.cutsBefore } : null);
      this.mesh.setMix(fade.mix);
      this.mesh.setArt(this.art);
      // Plain fog keeps the look where the canvas shows the players' picture too: it rests while the fog is opaque
      this.mesh.setGmLook(this.art ? null : (this.look ??= new FogGmLookFilter()), this.readsBeneath);
    } else {
      this.mesh?.destroy();
      this.mesh = null;
    }
    // The mesh's uniforms and its place beside the sprite are invisible to the scene graph
    requestRender(this.app);
  }

  /** How far a fade has come. */
  setMix(mix: number): void {
    this.mesh?.setMix(mix);
  }

  /** The fog's texture is about to be destroyed: the mesh lets go of it. */
  releaseFog(): void {
    this.mesh?.releaseFog();
  }

  destroy(): void {
    this.mesh?.destroy();
    this.mesh = null;
    this.look?.destroy();
    this.look = null;
  }
}
