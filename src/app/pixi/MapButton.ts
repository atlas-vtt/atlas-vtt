import { CanvasSource, Container, Graphics, Sprite, Texture } from 'pixi.js';
import { canvasBadgeColors } from './utils/canvasBadgeColors';
import { textureCanvas } from './utils/textureCanvas';
import { drawRaisedDisc, UI_HAIRLINE } from './utils/uiParts';

/** The glyphs of the map's round buttons: the paths of Lucide's icons, on their 24 × 24 canvas. */
const GLYPHS = {
  plus: ['M5 12h14', 'M12 5v14'],
  minus: ['M5 12h14'],
  chevronLeft: ['m15 18-6-6 6-6'],
  chevronRight: ['m9 18 6-6-6-6'],
  rotate: ['M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8', 'M21 3v5h-5'],
} as const;
export type MapButtonGlyph = keyof typeof GLYPHS;

const GLYPH_SPACE = 24;
/** Pixels a glyph is painted with, sharp on a button at full zoom on a dense screen. */
const GLYPH_PIXELS = 192;
/** Lucide's own stroke on its canvas, as Atlas' toolbars draw it. */
const GLYPH_STROKE = 2;
/** The share of a button's diameter its glyph's canvas takes. */
const GLYPH_SHARE = 0.56;
const REST_ALPHA = 0.8;

const glyphTextures = new Map<MapButtonGlyph, Texture>();

/** The glyph in white, for a tint, painted once for every button that shows it; null without a 2D canvas. */
function glyphTexture(glyph: MapButtonGlyph): Texture | null {
  const known = glyphTextures.get(glyph);
  if (known) return known;
  const drawn = textureCanvas(GLYPH_PIXELS, GLYPH_PIXELS);
  if (!drawn) return null;
  const { canvas, context } = drawn;
  context.scale(GLYPH_PIXELS / GLYPH_SPACE, GLYPH_PIXELS / GLYPH_SPACE);
  context.strokeStyle = '#ffffff';
  context.lineWidth = GLYPH_STROKE;
  context.lineCap = 'round';
  context.lineJoin = 'round';
  for (const path of GLYPHS[glyph]) context.stroke(new Path2D(path));
  const texture = new Texture({ source: new CanvasSource({ resource: canvas, autoGenerateMipmaps: true, scaleMode: 'linear' }) });
  glyphTextures.set(glyph, texture);
  return texture;
}

/**
 * A round button on the map (a token's +/- buttons, its resize and rotate handles, the handles that
 * turn a selection or a drawing) in the look of Atlas' toolbars: the theme's face and hairline, a
 * soft shadow, a quiet glyph in the theme's ink that comes forward while `emphasised`: hovered, or
 * held. What a press does, and where it is taken, is its owner's.
 */
export class MapButton extends Container {
  private readonly disc = new Graphics();
  private readonly glyph = new Sprite({ anchor: 0.5 });
  private emphasised = false;

  constructor(private readonly shape: MapButtonGlyph, private radius: number, private readonly hairline = UI_HAIRLINE) {
    super();
    this.addChild(this.disc, this.glyph);
    this.paint();
  }

  setEmphasised(emphasised: boolean): void {
    if (this.emphasised === emphasised) return;
    this.emphasised = emphasised;
    this.paint();
  }

  setRadius(radius: number): void {
    if (this.radius === radius) return;
    this.radius = radius;
    this.paint();
  }

  /** Paints the button in the theme's colours as they are now. */
  paint(): void {
    if (this.destroyed) return;
    this.disc.clear();
    drawRaisedDisc(this.disc, this.radius, this.emphasised, this.hairline);
    this.glyph.texture = glyphTexture(this.shape) ?? Texture.EMPTY;
    this.glyph.setSize(2 * this.radius * GLYPH_SHARE);
    this.glyph.tint = canvasBadgeColors().stroke;
    this.glyph.alpha = this.emphasised ? 1 : REST_ALPHA;
  }
}
