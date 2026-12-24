import { Container, Graphics, type Ticker } from 'pixi.js';
import { barDimensions } from '../../../styles/designTokens';
import { resourceColor } from '../../../resources/resourceColors';
import type { VisibleResource } from '../../../resources/resourceTypes';
import { ResourceBarLabel } from '../../ResourceBarLabel';
import { canvasSurfaceColors, canvasWellColor } from '../../utils/canvasBadgeColors';
import { destroyTree } from '../../utils/destroyTree';
import { squareCorners } from '../../utils/squareCorners';
import { drawFlat, drawRaised, type PartBox } from '../../utils/uiParts';
import { AnimatedBarFill } from '../AnimatedBarFill';
import { colorNumber, GAUGE_LOOK } from './gaugeLook';
import { showsPoints } from './wheelGeometry';

/** How far the lines between a bar's points step back behind its numbers. */
const DIVISIONS_BEHIND_TEXT = 0.7;

/** One resource as a pill bar in the gauges' look, with "x / y" in it and, where its points are few, a line between each two. */
export class ResourceBarView {
  readonly view = new Container();
  private readonly track = new Graphics();
  private readonly fill: AnimatedBarFill;
  private readonly divisions = new Graphics();
  private readonly label = new ResourceBarLabel();
  private color = 0xffffff;
  /** What the track and the divisions were last drawn for: both stand still while the value changes. */
  private drawnTrack = '';
  private drawnDivisions = '';

  constructor(ticker: Ticker | null) {
    this.fill = new AnimatedBarFill(() => this.color, ticker);
    this.label.alpha = 0;
    this.view.addChild(this.track, this.fill.view, this.divisions, this.label);
  }

  /** Shows `resource` with the bar's top edge at `top`; returns the height it takes. */
  update({ definition, value }: VisibleResource, top: number, animate: boolean): number {
    const { width, height } = barDimensions.token;
    this.color = colorNumber(resourceColor(definition, value));
    const { rim } = GAUGE_LOOK;
    const well: PartBox = { x: -width / 2 + rim, y: top + rim, width: width - 2 * rim, height: height - 2 * rim };
    this.drawTrack(top, well);
    // A static value fills its bar: there is no share of it to show
    const fixed = definition.direction === 'static';
    this.drawDivisions(well, !fixed && showsPoints(value.max) ? value.max : 1);
    this.fill.set(fixed ? 1 : value.max > 0 ? value.current / value.max : 0, well, animate);
    if (fixed) this.label.setFixed(value.max);
    else this.label.setValue(value);
    this.label.position.set(0, top + height / 2);
    return height;
  }

  get textAlpha(): number {
    return this.label.alpha;
  }

  setTextAlpha(alpha: number): void {
    this.label.alpha = alpha;
    this.divisions.alpha = 1 - DIVISIONS_BEHIND_TEXT * alpha;
  }

  setResolution(resolution: number): void {
    this.label.setResolution(resolution);
  }

  destroy(): void {
    this.fill.destroy();
    destroyTree(this.view);
  }

  private drawTrack(top: number, well: PartBox): void {
    const { face, border } = canvasSurfaceColors();
    const dark = canvasWellColor();
    const key = `${top}|${squareCorners()}|${face}|${border}|${dark}`;
    if (key === this.drawnTrack) return;
    this.drawnTrack = key;
    const { width, height } = barDimensions.token;
    this.track.clear();
    drawRaised(this.track, { x: -width / 2, y: top, width, height });
    drawFlat(this.track, well, dark);
  }

  private drawDivisions(well: PartBox, points: number): void {
    const dark = canvasWellColor();
    const key = `${well.y}|${points}|${dark}`;
    if (key === this.drawnDivisions) return;
    this.drawnDivisions = key;
    this.divisions.clear();
    for (let i = 1; i < points; i++) {
      const x = well.x + (well.width / points) * i - GAUGE_LOOK.division / 2;
      this.divisions.rect(x, well.y, GAUGE_LOOK.division, well.height).fill(dark);
    }
  }
}
