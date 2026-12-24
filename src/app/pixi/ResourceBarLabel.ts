import { Container, Text, TextStyle } from 'pixi.js';
import { canvasBadgeColors, isDarkTheme } from './utils/canvasBadgeColors';
import { CANVAS_FONT, TOKEN_TEXT_RESOLUTION } from './token-renderer/tokenSizing';
import type { ResourceValue } from './tokenValueEditor';

/** Horizontal distance from the bar centre to the near edge of each number, in bar pixels. */
export const RESOURCE_NUMBER_GAP = 1.7;

const styles = new Map<number, TextStyle>();

/**
 * How a wheel writes its number, in ink `fill`: on the theme's own surface, never across a fill. One
 * style object per ink: PIXI shares a text's texture only among texts of the same string, resolution
 * and `TextStyle` instance, so the same number on 300 tokens is rasterised and uploaded once. Never
 * change one in place.
 */
export function resourceNumberStyle(fill: number): TextStyle {
  let style = styles.get(fill);
  if (!style) {
    style = new TextStyle({ fontFamily: CANVAS_FONT, fontSize: 18, fill, fontWeight: '600' });
    styles.set(fill, style);
  }
  return style;
}

/** Held against any colour a bar may have: white on a dark edge, or dark on a light one where the empty part of a bar is pale. */
const BAR_INK = { dark: { fill: 0xffffff, edge: 0x101012, alpha: 0.55 }, light: { fill: 0x17171a, edge: 0xffffff, alpha: 0.6 } } as const;
const barStyles = new Map<'dark' | 'light', TextStyle>();

/** How a bar writes its numbers, which lie across the end of its fill; shared as `resourceNumberStyle`'s are. */
export function barNumberStyle(): TextStyle {
  const theme = isDarkTheme() ? 'dark' : 'light';
  let style = barStyles.get(theme);
  if (!style) {
    const { fill, edge, alpha } = BAR_INK[theme];
    style = new TextStyle({
      fontFamily: CANVAS_FONT, fontSize: 19, fill, fontWeight: '700',
      stroke: { color: edge, alpha, width: 2.5, join: 'round' },
      // Without a distance: PIXI counts one into the text's size, which moves the number off its middle
      dropShadow: { color: edge, alpha, blur: 3, distance: 0 },
      padding: 6,
    });
    barStyles.set(theme, style);
  }
  return style;
}
/** The numbers are drawn large and scaled down, so they stay crisp when zoomed in. */
export const RESOURCE_NUMBER_SCALE = 0.333;
/** The maximum steps back behind the number that changes. */
const MAXIMUM_ALPHA = 0.86;

/** How much larger a number stands for a moment as it changes. */
export const NUMBER_BEAT = 0.22;

/** A number in the resources' style, at their size. Its texture has mipmaps: at most zooms it is shown much smaller than it is painted. */
export function createResourceNumber(label?: string): Text {
  const text = new Text({ ...(label && { label }), text: '', resolution: TOKEN_TEXT_RESOLUTION, style: resourceNumberStyle(0xffffff), autoGenerateMipmaps: true });
  text.scale.set(RESOURCE_NUMBER_SCALE);
  return text;
}

/** Writes a wheel's number in the theme's ink. */
export function inkNumber(text: Text): void {
  const style = resourceNumberStyle(canvasBadgeColors().stroke);
  if (text.style !== style) text.style = style;
}

/** Current and maximum numbers hugging a central slash, each in its own clickable half of the bar. */
export class ResourceBarLabel extends Container {
  private currentText: Text;
  private separator: Text;
  private maximumText: Text;

  constructor() {
    super();
    this.currentText = this.createNumber('resource-current', 1, -RESOURCE_NUMBER_GAP);
    this.separator = this.createNumber('resource-separator', 0.5, 0);
    this.separator.text = '/';
    this.maximumText = this.createNumber('resource-max', 0, RESOURCE_NUMBER_GAP);
    this.separator.alpha = MAXIMUM_ALPHA;
    this.maximumText.alpha = MAXIMUM_ALPHA;
  }

  setValue(value: ResourceValue): void {
    this.currentText.text = String(value.current);
    this.maximumText.text = String(value.max);
    this.layout(false);
  }

  /** A value that does not count: the one number, centred. */
  setFixed(value: number): void {
    this.currentText.text = String(value);
    this.layout(true);
  }

  /** The changed number's beat, 1 to 0: the maximum beside it stands still. */
  setBeat(beat: number): void {
    this.currentText.scale.set(RESOURCE_NUMBER_SCALE * (1 + NUMBER_BEAT * beat));
  }

  private layout(fixed: boolean): void {
    const style = barNumberStyle();
    for (const text of [this.currentText, this.separator, this.maximumText]) if (text.style !== style) text.style = style;
    this.separator.visible = !fixed;
    this.maximumText.visible = !fixed;
    this.currentText.anchor.x = fixed ? 0.5 : 1;
    this.currentText.position.x = fixed ? 0 : -RESOURCE_NUMBER_GAP;
  }

  /** Rasterisation resolution of the numbers; set only when it changes, since each change re-rasterises. */
  setResolution(resolution: number): void {
    for (const text of this.children) {
      if (text instanceof Text && text.resolution !== resolution) text.resolution = resolution;
    }
  }

  private createNumber(label: string, anchorX: number, x: number): Text {
    const text = createResourceNumber(label);
    text.anchor.set(anchorX, 0.5);
    text.position.x = x;
    this.addChild(text);
    return text;
  }
}
