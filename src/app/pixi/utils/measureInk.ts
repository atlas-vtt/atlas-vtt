import { AlphaFilter, Container, Graphics, GraphicsContext } from 'pixi.js';
import type { Point } from '../../grid/hexGeometry';
import { CANVAS_INK, INK_SHADE, type InkBand } from './canvasInk';
import { destroyTree } from './destroyTree';
import type { HideableLayer } from '../playerSafeFrame';

/** Opacity of a measured area's fill: present, never hiding the map. */
const AREA_ALPHA = 0.14;

/** The middle of a ring dot: white, as the handles of a selected token. */
const HOLLOW_MIDDLE = 0xffffff;

/** Builds a path in screen pixels on `graphics`, ready to stroke or fill. */
export type InkTrace = (graphics: Graphics) => void;

/**
 * The dark line on either side of a measurement's stroke, in screen pixels: a casing, heavier than
 * the selection's keyline, since a measurement takes any colour and must read on any map.
 */
export const MEASURE_CASING = { width: 1.5, alpha: 0.7 } as const;

/** The dark bands about a line of `stroke` screen pixels, outermost first: the shade, then the casing. */
export function darkBands(stroke: number): InkBand[] {
  const cased = stroke + 2 * MEASURE_CASING.width;
  let reach = 0;
  const shade = INK_SHADE.map((band) => {
    reach += band.width;
    return { width: cased + 2 * reach, alpha: band.alpha };
  });
  return [...shade.reverse(), { width: cased, alpha: MEASURE_CASING.alpha }];
}

/**
 * The surface measurements are drawn on: their areas' washes beneath, and their lines composed in
 * one layer (a pass-through filter) laid onto the map as one, as the laser is. Max blending needs an
 * empty surface, and one layer for every measurement on it costs one pass however many there are.
 */
export class MeasureInkLayer {
  readonly view: Container;
  readonly areas = new Container({ label: 'measure-areas' });
  readonly lines = new Container({ label: 'measure-lines' });
  private readonly composite = new AlphaFilter({ alpha: 1, resolution: 'inherit', antialias: 'inherit' });

  constructor(label = 'measures') {
    // Its own render group: a measurement redrawn at every pointer move would otherwise make PIXI rebuild the viewport's whole group.
    this.view = new Container({ label, eventMode: 'none', interactiveChildren: false, isRenderGroup: true });
    this.lines.filters = [this.composite];
    this.view.addChild(this.areas, this.lines);
  }

  destroy(): void {
    destroyTree(this.view);
    this.composite.destroy();
  }
}

/** Shows or hides several display objects as one. */
export class LinkedLayers implements HideableLayer {
  constructor(private readonly layers: readonly HideableLayer[]) {}

  get visible(): boolean {
    return this.layers.every((layer) => layer.visible);
  }

  set visible(visible: boolean) {
    for (const layer of this.layers) layer.visible = visible;
  }
}

/**
 * A measurement drawn on a `MeasureInkLayer` in its colour over a dark casing, at its size on
 * screen: `begin` scales it to the zoom, and the drawing calls take world points. Its pieces never add
 * up where they meet (at a joint, where a dot sits on the line, where a cone's edges join its arc):
 * an area's wash is one shape beneath; the dark bands are drawn with max blending, so a pixel takes
 * the darkest band over it, of this measurement or another, and never their sum; the accent above
 * them is opaque. `shape` shows or hides the measurement alone.
 */
export class MeasureInk {
  readonly shape: HideableLayer;
  private readonly area = new Graphics({ label: 'measure-area' });
  private readonly line = new Container({ label: 'measure-line' });
  private readonly dark = new Graphics({ label: 'measure-dark', blendMode: 'max' });
  private readonly accent = new Graphics({ label: 'measure-accent' });
  private zoom = 1;
  /** Its size as a share of its own about `about` (world), while it comes or goes. */
  private grow = 1;
  private about: Point = { x: 0, y: 0 };
  /** How far it is drawn from where it lies, world pixels: it goes with a token drawn on its way. */
  private shift: Point = { x: 0, y: 0 };
  /**
   * Its drawing at the zoom of a picture through a camera of its own (`standFor`), one context per
   * Graphics, kept from frame to frame: drawn again only for another zoom, or once it was begun
   * anew (`zoom` null). Made the first time; destroyed with the measurement.
   */
  private stood: { zoom: number | null; readonly contexts: readonly GraphicsContext[] } | null = null;

  constructor(layer: MeasureInkLayer) {
    this.line.addChild(this.dark, this.accent);
    layer.areas.addChild(this.area);
    layer.lines.addChild(this.line);
    this.shape = new LinkedLayers([this.area, this.line]);
  }

  /** Moves the drawing onto `layer`, above what is drawn there. */
  onto(layer: MeasureInkLayer): void {
    if (this.area.parent === layer.areas) return;
    layer.areas.addChild(this.area);
    layer.lines.addChild(this.line);
  }

  /** Clears the drawing and sizes what follows for `zoom` (screen pixels per world unit). */
  begin(zoom: number): void {
    this.zoom = validZoom(zoom);
    this.place();
    this.clear();
  }

  /**
   * Stands as `draw` inks it at `zoom`, as after a `begin` there, until the returned function puts
   * back the drawing as it is, for a picture through a camera of its own: its strokes are screen pixels.
   * That drawing is kept until it is begun or cleared again, so a picture taken at every frame
   * draws nothing anew, as PIXI's Graphics guide asks: a Graphics drawn again is tessellated again
   * and its buffers uploaded again, and a context swapped in is not.
   */
  standFor(zoom: number, draw: () => void): () => void {
    const drawnZoom = this.zoom;
    const at = validZoom(zoom);
    if (at === drawnZoom) return (): void => undefined;
    const parts = [this.area, this.dark, this.accent];
    const own = parts.map((part) => part.context);
    const stood = (this.stood ??= { zoom: null, contexts: parts.map(() => new GraphicsContext()) });
    parts.forEach((part, index) => { part.context = stood.contexts[index]!; });
    this.zoom = at;
    this.place();
    if (stood.zoom !== at) {
      for (const part of parts) part.clear();
      draw();
      stood.zoom = at;
    }
    return () => {
      parts.forEach((part, index) => { part.context = own[index]!; });
      this.zoom = drawnZoom;
      this.place();
    };
  }

  /**
   * Fades the drawing to `alpha` and sizes it at `grow` of its own about the world point `about`, as
   * it comes onto the map or leaves it, and draws it `shift` world pixels from where it lies.
   */
  present(alpha: number, grow: number, about: Point, shift: Point = { x: 0, y: 0 }): void {
    this.area.alpha = alpha;
    this.line.alpha = alpha;
    this.grow = grow;
    this.about = about;
    this.shift = shift;
    this.place();
  }

  /** Drawn in screen pixels, scaled back to the world: `about` stays where it is whatever the growth. */
  private place(): void {
    const { zoom, grow, about, shift } = this;
    for (const part of [this.area, this.line]) {
      part.scale.set(grow / zoom);
      part.pivot.set(about.x * zoom, about.y * zoom);
      part.position.set(about.x + shift.x, about.y + shift.y);
    }
  }

  clear(): void {
    if (this.stood) this.stood.zoom = null;
    this.area.clear();
    this.dark.clear();
    this.accent.clear();
  }

  /** Where a world point lies in the drawing's screen pixels. */
  screen(point: Point): Point {
    return { x: point.x * this.zoom, y: point.y * this.zoom };
  }

  /** Strokes `trace` in `color`, held by its dark bands. */
  stroke(trace: InkTrace, color: number): void {
    for (const band of darkBands(CANVAS_INK.stroke)) {
      trace(this.dark);
      this.dark.stroke({ width: band.width, color: 0x000000, alpha: band.alpha, cap: 'round', join: 'round' });
    }
    trace(this.accent);
    this.accent.stroke({ width: CANVAS_INK.stroke, color, cap: 'round', join: 'round' });
  }

  /**
   * A dot of `radius` screen pixels at the world point, in the same ink as the line it sits on; a
   * `hollow` one is a ring of the line's width around a white middle.
   */
  dot(point: Point, radius: number, color: number, hollow = false): void {
    const { x, y } = this.screen(point);
    for (const band of darkBands(2 * radius)) this.dark.circle(x, y, band.width / 2).fill({ color: 0x000000, alpha: band.alpha });
    this.accent.circle(x, y, radius).fill(color);
    if (hollow) this.accent.circle(x, y, radius - CANVAS_INK.stroke).fill(HOLLOW_MIDDLE);
  }

  /** Fills `trace` with a light, even wash of `color`. */
  fill(trace: InkTrace, color: number): void {
    trace(this.area);
    this.area.fill({ color, alpha: AREA_ALPHA });
  }

  /** Takes the measurement off its layer. */
  destroy(): void {
    destroyTree(this.area);
    destroyTree(this.line);
    this.stood?.contexts.forEach((context) => context.destroy());
    this.stood = null;
  }
}

function validZoom(zoom: number): number {
  return Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
}
