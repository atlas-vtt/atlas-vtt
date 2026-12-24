import { Container, Graphics, Text } from 'pixi.js';
import { canvasBadgeColors } from '../../utils/canvasBadgeColors';
import { squareCorners } from '../../utils/squareCorners';
import { destroyTree } from '../../utils/destroyTree';
import { drawRaised } from '../../utils/uiParts';
import { nameplateStyle } from '../nameplateStyle';
import { NAMEPLATE_TEXT, TOKEN_TEXT_RESOLUTION } from '../tokenSizing';

/** In screen pixels: a tooltip's, small. */
const CHIP = { height: 22, padding: 8, font: 12, gap: 9, dot: 3, dotGap: 6 } as const;

/** From the view's edge to the chip, in screen pixels. */
const VIEW_MARGIN = 8;

/** One short line on a pill below something on the map, after a dot in the colour of what it speaks of: what a gauge is, what a press on it changes. It keeps its size on screen. */
export class HintChip {
  readonly view = new Container({ label: 'hintChip', eventMode: 'none', interactiveChildren: false, visible: false });
  private readonly pill = new Graphics();
  private readonly text = new Text({ text: '', anchor: 0.5, style: nameplateStyle(0xffffff), resolution: TOKEN_TEXT_RESOLUTION, autoGenerateMipmaps: true });
  private drawn = '';
  private width = 0;

  constructor() {
    this.text.scale.set(CHIP.font / NAMEPLATE_TEXT.fontSize);
    this.view.addChild(this.pill, this.text);
  }

  /** Writes `text` after a dot in `color`; an empty one leaves nothing to show. */
  write(text: string, color = 0): void {
    this.view.visible = text !== '';
    const { background, stroke } = canvasBadgeColors();
    const key = `${text}|${color}|${background}|${stroke}|${squareCorners()}`;
    if (text === '' || key === this.drawn) return;
    this.drawn = key;
    this.text.style = nameplateStyle(stroke);
    this.text.text = text;
    const lead = 2 * CHIP.dot + CHIP.dotGap;
    const width = this.width = this.text.getLocalBounds().width * this.text.scale.x + lead + 2 * CHIP.padding;
    this.text.position.x = lead / 2;
    this.pill.clear();
    drawRaised(this.pill, { x: -width / 2, y: -CHIP.height / 2, width, height: CHIP.height }, { hairline: 1 });
    this.pill.circle(-width / 2 + CHIP.padding + CHIP.dot, 0, CHIP.dot).fill(color);
  }

  /** Moves it back into a view `width` screen pixels wide, which it may not leave. */
  keepWithin(width: number): void {
    const half = this.width / 2 + VIEW_MARGIN;
    const { x } = this.view.getGlobalPosition();
    const wanted = Math.max(half, Math.min(width - half, x));
    if (wanted !== x) this.view.position.x += (wanted - x) * this.view.scale.x;
  }

  /** Stands `gap` screen pixels under the point (`x`, `y`) of its container, one of them being `pixel` of its units. */
  place(x: number, y: number, pixel: number, gap: number = CHIP.gap): void {
    this.view.scale.set(pixel);
    this.view.position.set(x, y + (gap + CHIP.height / 2) * pixel);
  }

  destroy(): void {
    destroyTree(this.view);
  }
}
