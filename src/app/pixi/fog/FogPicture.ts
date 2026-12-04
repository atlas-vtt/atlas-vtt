/**
 * The fog's picture: the committed coverage of the level shown, and a stroke under way on it,
 * drawn on one Canvas-backed sprite that every picture of the map shows at its own opacity, the
 * players' too: a stroke is drawn on it only where the players may see it at once (what hides,
 * and the brush). An edit of the fog fades from the picture before it to the new one (`FogFade`).
 */
import * as PIXI from 'pixi.js';
import type { Renderer } from 'pixi.js';
import type { StoreApi } from 'zustand';
import type { ViewAtlasState } from '../../storeFactory';
import type { FogBounds, FogOperation } from '../../types/fogTypes';
import type { FogEdge } from '../../fog/fogEdge';
import { fogPictureStep } from '../../fog/fogFade';
import type { FogCoverageCache } from '../../fog/FogCoverageCache';
import { DEFAULT_GM_FOG_OPACITY } from '../../fog/gmFogOpacity';
import type { MapRect } from '../../grid/cellNumbering';
import { levelObjects } from '../../levels/levelObjects';
import { levelMapKey } from '../../levels/sceneLevels';
import { prefersReducedMotion } from '../../utils/motion';
import type { LayerVisibility } from '../playerSafeFrame';
import { deviceProfile } from '../../platform/deviceProfile';
import { maxTextureSide } from '../lighting/engine/gpu';
import { requestRender } from '../RenderScheduler';
import { FogCanvasCompositor } from './FogCanvasCompositor';
import { FogArt, vaultFogPictures, type FogArtDeps } from './FogArt';
import { FogDrawing } from './FogDrawing';
import { FogFade } from './FogFade';
import { fogBoundsChanged, fogCanvasBounds } from './fogBounds';
import { ringedCanvasRect, type CanvasRect, type FogCanvasFrame } from './fogChangedRect';
import { changedOnCanvas, strokeShapes, type DrawnFog } from './fogDrawn';
import { RectCanvasSource } from '../utils/RectCanvasSource';
import { fogCanvasLimits, sameFogCanvasLimits, type FogCanvasBudget, type FogCanvasLimits } from '../../fog/fogCanvasSize';

const EMPTY_FOG: Readonly<Record<string, FogOperation>> = Object.freeze({});
/** Canvas pixels per world pixel. */
const CANVAS_SCALE = 0.5;

/** A texture of the fog's canvas, which takes only what changed of it (`RectCanvasSource`). */
function canvasTexture(canvas: HTMLCanvasElement): PIXI.Texture<RectCanvasSource> {
  return new PIXI.Texture<RectCanvasSource>({ source: new RectCanvasSource(canvas) });
}

/** The fog of the level the view shows. */
export function viewedFog(state: ViewAtlasState): Readonly<Record<string, FogOperation>> {
  return levelObjects(state)?.fog ?? EMPTY_FOG;
}

export interface FogPictureDeps {
  /** The fog's layer, which the picture's sprite joins. */
  readonly layer: PIXI.Container;
  readonly app: PIXI.Application;
  readonly store: StoreApi<ViewAtlasState>;
  /** The map image in world space, read whenever the canvas is sized. */
  readonly mapRect: () => MapRect | null;
  /** The committed shapes, shared with whoever asks what the fog covers. */
  readonly coverage: FogCoverageCache;
  /** Whether the canvas shows the players' picture now (`CanvasAudience.showsPlayers`). */
  readonly showsPlayers: () => boolean;
  /** A fade ended: fog that faded away no longer needs showing. */
  readonly onFadeEnd?: () => void;
  /** Where the fog's picture is read from; the vault without it. */
  readonly pictures?: FogArtDeps['pictures'];
  /** How large the fog's canvas may be; this device's budgets without it. The renderer's largest texture limits it too. */
  readonly canvasBudget?: FogCanvasBudget;
}

export class FogPicture {
  /** What the fog code shows and hides; the edge's mesh draws in its place while the fog has an edge, fades or shows a picture. */
  readonly sprite: PIXI.Sprite;
  private texture: PIXI.Texture<RectCanvasSource>;
  private readonly compositor: FogCanvasCompositor;
  private readonly drawing: FogDrawing;
  private readonly art: FogArt;
  /** How opaque the fog is in the GM's view (`setGmOpacity`). */
  private gmOpacity = DEFAULT_GM_FOG_OPACITY;
  private readonly fade: FogFade;
  /** The fog the canvas shows, and the map and level it is of; null before the first picture, and once the canvas was cleared or sized anew. */
  private shown: { readonly fog: Readonly<Record<string, FogOperation>>; readonly key: string | null } | null = null;
  /** The canvas shows a stroke under way, or the fog that came of one in the task that ended it. */
  private stroke: 'none' | 'shown' | 'settling' = 'none';
  /** Whether the fog could be drawn the last time; where it could not, the canvas is covered. */
  private rendered = true;
  /** What the canvas holds, and so its texture; null where that is not known, as before the first picture, once cleared or covered. */
  private held: DrawnFog | null = null;
  /** The longest texture side the renderer last told; null before it told one. */
  private textureSide: number | null = null;

  constructor(private readonly deps: FogPictureDeps) {
    const bounds = this.bounds();
    this.compositor = new FogCanvasCompositor(bounds, CANVAS_SCALE, deps.coverage, () => levelMapKey(deps.store.getState().mapPath, deps.store.getState()), this.limits());
    this.texture = canvasTexture(this.compositor.getCanvas());
    this.compositor.getCanvas().addEventListener('contextrestored', this.drawAgain);
    this.sprite = new PIXI.Sprite(this.texture);
    this.sprite.position.set(bounds.x, bounds.y);
    this.sprite.width = bounds.width;
    this.sprite.height = bounds.height;
    this.sprite.alpha = this.alpha();
    this.sprite.visible = false;
    this.sprite.eventMode = 'none';
    this.sprite.zIndex = 999;
    deps.layer.addChild(this.sprite);
    this.drawing = new FogDrawing(this.sprite, deps.app, () => this.compositor.getCanvas());
    this.drawing.setGmView(!deps.showsPlayers());
    this.fade = new FogFade({
      step: () => {
        this.drawing.setMix(this.fade.mix);
        // A uniform of the mesh's shader is invisible to the scene graph
        requestRender(deps.app);
      },
      switched: () => this.drawing.setMix(this.fade.mix),
      changed: () => this.drawing.follow(this.fade),
      ended: () => {
        deps.onFadeEnd?.();
        requestRender(deps.app);
      },
    });
    this.art = new FogArt({
      store: deps.store,
      pictures: deps.pictures ?? vaultFogPictures(deps.store, () => this.textureSide),
      mapRect: deps.mapRect,
      changed: (art) => {
        this.drawing.setArt(art);
        this.drawing.follow(this.fade);
      },
    });
    // The GM's look asks for the mesh before any edge, picture or fade does
    this.drawing.follow(this.fade);
  }

  /** Whether the fog is fading from the picture before an edit to the one it has now. */
  get fading(): boolean {
    return this.fade.running;
  }

  /** Whether the canvas shows a stroke under way on the fog. */
  get showsStroke(): boolean {
    return this.stroke === 'shown';
  }

  /** Whether there is fog to show: some in the scene, fog still fading away, or the cover of fog that cannot be drawn. */
  get hasFog(): boolean {
    return Object.keys(viewedFog(this.deps.store.getState())).length > 0 || !this.rendered || this.fade.running;
  }

  /** How the fog's edge looks, in every picture of the map. */
  setEdge(edge: FogEdge): void {
    // The picture a fade comes from has the edge that goes
    this.fade.end();
    this.drawing.setEdge(edge);
    this.compositor.setEdgeWidth(edge.width, this.deps.mapRect);
    this.drawing.follow(this.fade);
    this.drawCommitted();
  }

  /** How opaque the fog is in the GM's view, as the GM set it for this device. */
  setGmOpacity(opacity: number): void {
    if (opacity === this.gmOpacity) return;
    this.gmOpacity = opacity;
    this.followView();
  }

  /** The canvas shows another view (the GM's, the session's, a peek): the fog takes that view's opacity. */
  followView(): void {
    if (this.drawing.setGmView(!this.deps.showsPlayers())) this.drawing.follow(this.fade);
    const alpha = this.alpha();
    if (alpha === this.sprite.alpha) return;
    this.sprite.alpha = alpha;
    // The edge's shader applies the sprite's opacity itself, which the scene graph does not see
    requestRender(this.deps.app);
  }

  /**
   * Draws the fog as the scene holds it; false where its geometry cannot be drawn and the canvas
   * is covered instead. An `edit` of the fog the picture shows fades from that picture to the new
   * one; anything else is shown at once (`fogPictureStep`).
   */
  drawCommitted(edit = false): boolean {
    const state = this.deps.store.getState();
    const fog = viewedFog(state);
    const key = levelMapKey(state.mapPath, state);
    const canMix = this.drawing.canMix();
    const next: DrawnFog = { fog, key, stroke: [], frame: this.frame() };
    const rect = changedOnCanvas(this.held, next);
    const step = fogPictureStep({
      edit,
      continues: this.shown !== null && this.shown.key === key,
      sameFog: this.shown?.fog === fog,
      stroke: this.stroke !== 'none',
      canMix,
      reducedMotion: canMix && prefersReducedMotion(this.deps.app.canvas),
    });
    if (step === 'cut') this.fade.end();
    // The part drawn anew is all that changes, at most the whole canvas, which the device's budget holds
    else if (step === 'fade' && rect) this.fade.start(this.compositor.getCanvas(), ringedCanvasRect(rect, next.frame.width, next.frame.height));
    if (rect) this.rendered = this.redraw(next, rect);
    // Fog that cannot be drawn covers the map at once
    if (!this.rendered) this.fade.end();
    this.shown = { fog, key };
    this.settleStroke();
    return this.rendered;
  }

  /** Ends a fade at once: the fog shows as the canvas holds it. */
  endFade(): void {
    this.fade.end();
  }

  /**
   * Draws the fog with a stroke under way on it (its shapes, where it takes several), also where
   * the scene holds no fog yet; without one, the fog alone.
   */
  drawStroke(stroke: FogOperation | readonly FogOperation[] | undefined): void {
    this.sprite.visible = true;
    const state = this.deps.store.getState();
    const shapes = strokeShapes(stroke);
    const next: DrawnFog = { fog: viewedFog(state), key: levelMapKey(state.mapPath, state), stroke: shapes, frame: this.frame() };
    const rect = changedOnCanvas(this.held, next);
    if (rect) this.redraw(next, rect, stroke);
    // The stroke is live: what comes of it is on the canvas already and has nothing to fade from
    this.stroke = shapes.length > 0 ? 'shown' : 'none';
  }

  /** Sizes the canvas to the map as it is shown now, within what the renderer's textures hold now. */
  fit(): void {
    const bounds = this.bounds();
    const limits = this.limits();
    if (!fogBoundsChanged(bounds, this.compositor.getBounds()) && sameFogCanvasLimits(limits, this.compositor.getLimits())) return;
    this.fade.end();
    this.shown = null;
    this.compositor.updateBounds(bounds, limits);
    this.drawing.releaseFog();
    if (!this.texture.destroyed) this.texture.destroy(true);
    this.texture = canvasTexture(this.compositor.getCanvas());
    this.held = null;
    this.sprite.texture = this.texture;
    this.sprite.position.set(bounds.x, bounds.y);
    this.sprite.width = bounds.width;
    this.sprite.height = bounds.height;
  }

  /** Clears the pixels of a map that is no longer shown; the shapes others read stay. */
  clear(): void {
    this.fade.end();
    this.shown = null;
    this.stroke = 'none';
    this.compositor.clearCanvas();
    // The texture keeps what it held until the next picture, which is drawn and taken whole
    this.held = null;
  }

  /**
   * Local player captures share the GM's renderer but must not share its fog opacity. A fade is
   * part of their picture as it is of the GM's: the same mix, at their opacity.
   */
  playerLayers(): LayerVisibility[] {
    return [{ layer: this.sprite, visible: this.sprite.visible, alpha: 1 }];
  }

  /**
   * The fog as translucent as the GM view shows it, also while the canvas is in session view or a
   * peek: for a picture of the scene, which shows the fog as a fade will leave it.
   */
  gmLayers(): LayerVisibility[] {
    return [{ layer: this.sprite, visible: this.sprite.visible, alpha: this.gmOpacity }, ...(this.fade.running ? [{ layer: this.fade, visible: false }] : [])];
  }

  destroy(): void {
    this.compositor.getCanvas().removeEventListener('contextrestored', this.drawAgain);
    this.fade.end();
    this.art.destroy();
    this.drawing.destroy();
    this.compositor.destroy();
    if (!this.texture.destroyed) this.texture.destroy(true);
  }

  /** How opaque the fog is drawn on this canvas now: as the players see it while it shows their view, a peek included. */
  private alpha(): number {
    return this.deps.showsPlayers() ? 1 : this.gmOpacity;
  }

  /** The fog's canvas as a change is placed on it: a change carries as far as the edge and the growth of a coarse canvas reach. */
  private frame(): FogCanvasFrame {
    const { width, height } = this.compositor.getCanvas();
    return { bounds: this.compositor.getBounds(), scale: this.compositor.getScale(), width, height, reach: this.drawing.edgeWidth + this.compositor.getGrowth(), map: this.deps.mapRect() };
  }

  /**
   * A stroke that ended is written in one task, sometimes as several writes (areas over cells that
   * do not touch): the fog of each is what the stroke showed, so none of them fades.
   */
  private settleStroke(): void {
    if (this.stroke !== 'shown') return;
    this.stroke = 'settling';
    queueMicrotask(() => { if (this.stroke === 'settling') this.stroke = 'none'; });
  }

  /**
   * How large the canvas may be: the device's budget, and the renderer's largest texture, which is read
   * at every fit. A renderer whose context is lost cannot tell it and draws nothing; it is read again
   * at the next fit after the context came back.
   */
  private limits(): FogCanvasLimits {
    const renderer: Renderer | undefined = this.deps.app.renderer;
    const told = renderer ? maxTextureSide(renderer) : null;
    this.textureSide = told ?? this.textureSide;
    return fogCanvasLimits(this.deps.canvasBudget ?? deviceProfile().budgets, this.textureSide, CANVAS_SCALE);
  }

  private bounds(): FogBounds {
    return fogCanvasBounds(this.deps.mapRect(), levelObjects(this.deps.store.getState())?.fog);
  }

  /**
   * The canvas came back blank after the GPU process died: Chromium keeps an accelerated canvas's
   * pixels there, and this one stays on the GPU for the blur a composite on every brush move runs.
   * The fog it showed is drawn again, and the fade's picture, lost with it, ends.
   */
  private readonly drawAgain = (): void => {
    if (!this.shown) return;
    this.fade.end();
    // The texture may have been made anew from the blank canvas meanwhile
    this.held = null;
    this.drawCommitted();
  };

  /**
   * Draws `next`, with `stroke` on it, into `rect` of the canvas, where it may differ from what the
   * canvas holds, and the texture takes the part the canvas changed: that rect, the whole canvas a
   * hard-edged fog at rest is drawn on, or the whole canvas covered where the fog cannot be drawn.
   * False for a covered canvas.
   */
  private redraw(next: DrawnFog, rect: CanvasRect, stroke?: FogOperation | readonly FogOperation[]): boolean {
    const { changed, drawn } = this.compositor.compositeIn(rect, next.fog, stroke);
    this.held = drawn ? next : null;
    if (this.texture.destroyed) return drawn;
    this.texture.source.updateRect(changed);
    // New pixels in an existing texture are invisible to the scene graph
    requestRender(this.deps.app);
    return drawn;
  }
}
