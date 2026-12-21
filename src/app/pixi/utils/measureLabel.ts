import { Container, Graphics, Text } from 'pixi.js';
import { NAMEPLATE_TEXT, TOKEN_TEXT_RESOLUTION } from '../token-renderer/tokenSizing';
import { mixColor } from '../../styles/designTokens';
import { canvasBadgeColors, isDarkTheme } from './canvasBadgeColors';
import { INK_SHADE } from './canvasInk';
import { destroyTree } from './destroyTree';
import { LABEL_LOOK, labelCenter, labelScale, labelTextResolution, pillSize, type LabelTarget, type Size } from './measureLabelLayout';
import { uiCorner } from './squareCorners';

/** The label's colours: the nameplate's, its rim mixed opaque from the nameplate's translucent border. */
export function labelColors(): { readonly text: number; readonly background: number; readonly border: number } {
  const { background, stroke } = canvasBadgeColors();
  return { text: stroke, background, border: mixColor(background, stroke, isDarkTheme() ? 0.4 : 0.3) };
}

function validZoom(zoom: number): number {
  return Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
}

/** The screen's pixels per CSS pixel, where there is a screen. */
function deviceRatio(): number {
  return typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1;
}

/**
 * A measurement's distance on a pill in the nameplate's look, laid out as token UI: in UI units, in a
 * container at the scale a selected token's UI has (`labelScale`), so a label and a nameplate side by
 * side are one family at every zoom. Its text is rasterised as the token UI's, more finely as it
 * grows on screen. A `relative` size below 1 makes a smaller label of the same look (a leg's length
 * beside a ruler's total).
 */
export class MeasureLabel {
  readonly view = new Container({ label: 'measure-label', eventMode: 'none', interactiveChildren: false });
  readonly text = new Text({
    text: '',
    anchor: 0.5,
    resolution: TOKEN_TEXT_RESOLUTION,
    style: { fontFamily: NAMEPLATE_TEXT.fontFamily, fontSize: NAMEPLATE_TEXT.fontSize, fontWeight: NAMEPLATE_TEXT.fontWeight, fill: 0xffffff },
  });
  private readonly pill = new Graphics();
  private target: LabelTarget | null = null;
  private gridSize = 70;
  /** The pill as it was last drawn, in UI units. */
  private size: Size = { width: 0, height: 0 };
  /**
   * What the pill was last drawn from: a pill drawn again the same is left alone, since any
   * redrawn Graphics makes PIXI rebuild the whole render group it lies in (the viewport's).
   */
  private drawn = '';

  constructor(private readonly relative = 1) {
    this.text.scale.set(NAMEPLATE_TEXT.textScale);
    this.text.alpha = NAMEPLATE_TEXT.alpha;
    this.view.addChild(this.pill, this.text);
  }

  /** Shows `distance` at `target` (world units), at `zoom`, sized for a grid of `gridSize` pixels. */
  show(distance: string, target: LabelTarget, zoom: number, gridSize: number): void {
    if (this.text.text !== distance) this.text.text = distance;
    this.target = target;
    this.gridSize = gridSize;
    this.redraw(zoom);
  }

  /** Draws the label again where it stands: the zoom or the theme changed. */
  redraw(zoom: number): void {
    const viewZoom = validZoom(zoom);
    const uiScale = labelScale(this.gridSize, viewZoom) * this.relative;
    const onScreen = uiScale * viewZoom;
    const resolution = labelTextResolution(uiScale, viewZoom, deviceRatio());
    // Every change of resolution rasterises the text again.
    if (this.text.resolution !== resolution) this.text.resolution = resolution;
    const colors = labelColors();
    if (this.text.style.fill !== colors.text) this.text.style.fill = colors.text;
    const bounds = this.text.getLocalBounds();
    const size = pillSize({ width: bounds.width * NAMEPLATE_TEXT.textScale, height: bounds.height * NAMEPLATE_TEXT.textScale });
    this.size = size;
    const drawn = `${size.width}|${size.height}|${uiCorner(size.radius)}|${colors.border}|${colors.background}|${onScreen}`;
    if (drawn !== this.drawn) {
      this.drawn = drawn;
      drawLabelPill(this.pill, size, colors, onScreen);
    }
    this.stand(viewZoom);
  }

  /**
   * Stands where, and as large as, it stands at `zoom`, drawn as it is, until the returned function
   * puts it back: a picture through a camera of its own (the player window's) shows it for that zoom.
   */
  standFor(zoom: number): () => void {
    const { scale, position } = this.view;
    const was = { scale: scale.x, x: position.x, y: position.y };
    this.stand(zoom);
    return () => {
      scale.set(was.scale);
      position.set(was.x, was.y);
    };
  }

  /** Stands where, and as large as, it stands at `zoom` by `target` (where it was shown), drawn as it is. */
  stand(zoom: number, target: LabelTarget | null = this.target): void {
    const at = validZoom(zoom);
    const uiScale = labelScale(this.gridSize, at) * this.relative;
    const onScreen = uiScale * at;
    const screenSize = { width: this.size.width * onScreen, height: this.size.height * onScreen };
    const center = target && labelCenter(target, screenSize, at, LABEL_LOOK.gap * onScreen);
    if (!center) return;
    this.view.scale.set(uiScale);
    this.view.position.set(center.x / at, center.y / at);
  }

  /** The pill's width and height as last drawn, in the label's UI units (its view's own scale). */
  get pillSize(): Size {
    return this.size;
  }

  destroy(): void {
    destroyTree(this.view);
  }
}

/**
 * Draws a label's pill on `g` in UI units, opaque, with the ink's soft shade beside it in screen
 * pixels (`onScreen` per UI unit): no translucent piece lies over another.
 */
export function drawLabelPill(g: Graphics, { width, height, radius: rounded }: Size & { radius: number }, colors: ReturnType<typeof labelColors>, onScreen: number): void {
  const radius = uiCorner(rounded);
  g.clear();
  let edge = 0;
  for (const band of INK_SHADE) {
    const bandWidth = band.width / onScreen;
    const grow = edge + bandWidth / 2;
    g.roundRect(-width / 2 - grow, -height / 2 - grow, width + 2 * grow, height + 2 * grow, radius > 0 ? radius + grow : 0)
      .stroke({ width: bandWidth, color: 0x000000, alpha: band.alpha });
    edge += bandWidth;
  }
  const inset = LABEL_LOOK.border;
  g.roundRect(-width / 2, -height / 2, width, height, radius).fill(colors.border);
  g.roundRect(-width / 2 + inset, -height / 2 + inset, width - 2 * inset, height - 2 * inset, Math.max(0, radius - inset)).fill(colors.background);
}
