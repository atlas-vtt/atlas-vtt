import { CanvasSource, Container, Graphics, Sprite, Texture } from 'pixi.js';
import { contrastRatio } from '../styles/designTokens';
import { canvasBadgeColors, canvasSurfaceColors } from './utils/canvasBadgeColors';
import { textureCanvas } from './utils/textureCanvas';
import { discBox, drawFlat, drawRaisedDisc, UI_HAIRLINE } from './utils/uiParts';

/** The glyphs of the map's round buttons: the paths of Lucide's icons, on their 24 × 24 canvas. */
const GLYPHS = {
  plus: ['M5 12h14', 'M12 5v14'],
  minus: ['M5 12h14'],
  resize: ['m18 8 4 4-4 4', 'M2 12h20', 'm6 8-4 4 4 4'],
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
const REST_ALPHA = 0.88;
/** The quiet well a button on a panel lies in, so its sign reads as one, and the well under the pointer and under a press. */
const PANEL_WELL = { rest: 0.11, over: 0.25, pressed: 0.36, share: 0.9 } as const;
/** A pressed button gives way under the pointer. */
const PRESSED_SCALE = 0.88;

/** White on a colour that carries it, near-black on a pale one. */
const inkOn = (color: number): number => (contrastRatio(color, 0xffffff) >= 2.6 ? 0xffffff : 0x171717);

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

/** How a button's disc is drawn: on its own over the map, or on a surface that carries it. */
export interface MapButtonLook {
  /** On a panel it lies in a quiet well, without a surface of its own. */
  readonly onPanel?: boolean;
  /** Width of the hairline around it, in its own units. */
  readonly hairline?: number;
}

/**
 * A round button on the map (a token's +/- buttons, its resize and rotate handles, the handles that
 * turn a selection or a drawing) in the look of Atlas' toolbars: the theme's face and hairline, a
 * soft shadow, a quiet glyph in the theme's ink that comes forward while `emphasised`: hovered, or
 * held. Pressed, it gives way at once. What a press does, and where it is taken, is its owner's.
 */
export class MapButton extends Container {
  private readonly disc = new Graphics();
  private readonly glyph = new Sprite({ anchor: 0.5 });
  private emphasised = false;
  private pressed = false;
  private held = false;

  constructor(private readonly shape: MapButtonGlyph, private radius: number, private readonly look: MapButtonLook = {}) {
    super();
    this.addChild(this.disc, this.glyph);
    this.paint();
  }

  setEmphasised(emphasised: boolean): void {
    if (this.emphasised === emphasised) return;
    this.emphasised = emphasised;
    this.paint();
  }

  setPressed(pressed: boolean): void {
    if (this.pressed === pressed) return;
    this.pressed = pressed;
    this.paint();
  }

  /** Keeps it lit in the accent, at its size, while what it was pressed for goes on: a drag. */
  setHeld(held: boolean): void {
    if (this.held === held) return;
    this.held = held;
    this.paint();
  }

  setRadius(radius: number): void {
    if (this.radius === radius) return;
    this.radius = radius;
    this.paint();
  }

  /** Comes forward under the pointer and gives way while pressed; `held` keeps it forward wherever the pointer goes. */
  followPointer(held: () => boolean = () => false): this {
    this.on('pointerover', () => this.setEmphasised(true));
    this.on('pointerout', () => { if (!held()) this.setEmphasised(false); });
    this.on('pointerdown', () => this.setPressed(true));
    for (const over of ['pointerup', 'pointerupoutside', 'pointercancel', 'pointerout'] as const) this.on(over, () => this.setPressed(false));
    return this;
  }

  /** Paints the button in the theme's colours as they are now. */
  paint(): void {
    if (this.destroyed) return;
    const forward = this.emphasised || this.pressed || this.held;
    this.disc.clear();
    if (!this.look.onPanel) drawRaisedDisc(this.disc, this.radius, this.held ? 'held' : this.pressed ? 'pressed' : this.emphasised ? 'over' : 'rest', this.look.hairline ?? UI_HAIRLINE);
    else drawFlat(this.disc, discBox(this.radius * PANEL_WELL.share), canvasBadgeColors().stroke, { disc: true, alpha: PANEL_WELL[this.pressed ? 'pressed' : this.emphasised ? 'over' : 'rest'] });
    this.glyph.texture = glyphTexture(this.shape) ?? Texture.EMPTY;
    this.glyph.setSize(2 * this.radius * GLYPH_SHARE);
    this.glyph.tint = this.held && !this.look.onPanel ? inkOn(canvasSurfaceColors('held').face) : canvasBadgeColors().stroke;
    this.glyph.alpha = forward ? 1 : REST_ALPHA;
    for (const part of [this.disc, this.glyph]) if (this.pressed) part.scale.set(part.scale.x * PRESSED_SCALE, part.scale.y * PRESSED_SCALE);
    if (!this.pressed) this.disc.scale.set(1);
  }
}
