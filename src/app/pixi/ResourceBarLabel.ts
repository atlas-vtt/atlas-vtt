import { Container, Text, TextStyle } from 'pixi.js';
import { canvasBadgeColors } from './utils/canvasBadgeColors';
import { CANVAS_FONT, TOKEN_TEXT_RESOLUTION } from './token-renderer/tokenSizing';
import type { ResourceValue } from './tokenValueEditor';

/** Horizontal distance from the bar centre to the near edge of each number, in bar pixels. */
export const RESOURCE_NUMBER_GAP = 1.7;

const styles = new Map<number, TextStyle>();

/**
 * How every resource writes its numbers, on a bar's row or in a wheel, in ink `fill`: always on the
 * theme's own surface, never across a fill. One style object per ink: PIXI shares a text's texture
 * only among texts of the same string, resolution and `TextStyle` instance, so the same number on 300
 * tokens is rasterised and uploaded once. Never change one in place.
 */
export function resourceNumberStyle(fill: number): TextStyle {
  let style = styles.get(fill);
  if (!style) {
    style = new TextStyle({ fontFamily: CANVAS_FONT, fontSize: 18, fill, fontWeight: '600' });
    styles.set(fill, style);
  }
  return style;
}
/** The numbers are drawn large and scaled down, so they stay crisp when zoomed in. */
export const RESOURCE_NUMBER_SCALE = 0.333;
/** The maximum steps back behind the number that changes. */
const MAXIMUM_ALPHA = 0.76;

/** How much larger a number stands for a moment as it changes. */
export const NUMBER_BEAT = 0.22;

/** A number in the resources' style, at their size. Its texture has mipmaps: at most zooms it is shown much smaller than it is painted. */
export function createResourceNumber(label?: string): Text {
  const text = new Text({ ...(label && { label }), text: '', resolution: TOKEN_TEXT_RESOLUTION, style: resourceNumberStyle(0xffffff), autoGenerateMipmaps: true });
  text.scale.set(RESOURCE_NUMBER_SCALE);
  return text;
}

/** Writes `text` in the theme's ink. */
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
    for (const text of [this.currentText, this.separator, this.maximumText]) inkNumber(text);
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
