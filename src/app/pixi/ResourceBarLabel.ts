import { Container, Text, TextStyle } from 'pixi.js';
import { mixColor } from '../styles/designTokens';
import { canvasBadgeColors, isDarkTheme } from './utils/canvasBadgeColors';
import { CANVAS_FONT, TOKEN_TEXT_RESOLUTION } from './token-renderer/tokenSizing';
import type { ResourceValue } from './tokenValueEditor';

/** Horizontal distance from the bar centre to the near edge of each number, in bar pixels. */
export const RESOURCE_NUMBER_GAP = 1.3;

const WHITE = 0xffffff;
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

/** What holds white numbers against a bar's colour: a dark edge on a dark theme, whose colours glow, and a deeper shade of the fill, with a breath of shadow, on a light theme. */
const EDGE = { color: 0x101012, alpha: 0.55 } as const;
const BREATH = { color: 0x101012, alpha: 0.5, blur: 2.5, distance: 0 } as const;
/** The edge's width, in the pixels the numbers are painted with: also of those that show none, which the copy in white must lie over exactly. */
const EDGE_WIDTH = 2.5;
/** How far from a light theme's fill towards black the edge of white numbers on it is: they read over the pale lines between its points too. */
const EDGE_SHADE = 0.42;
type NumberHold = 'edge' | 'breath' | 'none';
const barStyles = new Map<string, TextStyle>();

/** How a bar writes its numbers in `fill`, on `ground` where that is one colour; shared as `resourceNumberStyle`'s are. */
function barNumberStyle(fill: number, hold: NumberHold, ground = 0): TextStyle {
  const key = `${fill}|${hold}|${ground}`;
  let style = barStyles.get(key);
  if (!style) {
    style = new TextStyle({
      fontFamily: CANVAS_FONT, fontSize: 19, fill, fontWeight: '700', padding: 6,
      // Without a distance: PIXI counts one into the text's size, which moves the number off its middle
      ...(hold === 'none' && { stroke: { color: fill, alpha: 0, width: EDGE_WIDTH } }),
      ...(hold === 'breath' && { stroke: { color: mixColor(ground, 0x000000, EDGE_SHADE), width: EDGE_WIDTH, join: 'round' }, dropShadow: BREATH }),
      ...(hold === 'edge' && { stroke: { ...EDGE, width: EDGE_WIDTH, join: 'round' }, dropShadow: { ...EDGE, blur: 3, distance: 0 } }),
    });
    barStyles.set(key, style);
  }
  return style;
}
/** The numbers are drawn large and scaled down, so they stay crisp when zoomed in. */
export const RESOURCE_NUMBER_SCALE = 0.333;
/** The maximum steps back behind the number that changes; less so in white on a fill, where it would pale into it. */
const MAXIMUM_ALPHA = 0.86;
const MAXIMUM_ON_FILL = 0.95;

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
  private fixed = false;
  /** The colour of the fill it lies on, of the copy that is seen there alone. */
  private ground = 0;

  /** `onFill`: the copy of the numbers that is seen on the bar's fill alone (`BarNumbers`). */
  constructor(private readonly onFill = false) {
    super();
    this.currentText = this.createNumber('resource-current', 1, -RESOURCE_NUMBER_GAP);
    this.separator = this.createNumber('resource-separator', 0.5, 0);
    this.separator.text = '/';
    this.maximumText = this.createNumber('resource-max', 0, RESOURCE_NUMBER_GAP);
    this.separator.alpha = this.maximumText.alpha = onFill ? MAXIMUM_ON_FILL : MAXIMUM_ALPHA;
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

  /** It lies on a fill in `color`. */
  setGround(color: number): void {
    if (color === this.ground) return;
    this.ground = color;
    this.layout(this.fixed);
  }

  /** The changed number's beat, 1 to 0: the maximum beside it stands still. */
  setBeat(beat: number): void {
    this.currentText.scale.set(RESOURCE_NUMBER_SCALE * (1 + NUMBER_BEAT * beat));
  }

  private layout(fixed: boolean): void {
    this.fixed = fixed;
    const style = isDarkTheme() ? barNumberStyle(WHITE, 'edge') : this.onFill ? barNumberStyle(WHITE, 'breath', this.ground) : barNumberStyle(canvasBadgeColors().stroke, 'none');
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
