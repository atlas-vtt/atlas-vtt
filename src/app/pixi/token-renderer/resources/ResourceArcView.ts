import { Container, Graphics, type Ticker } from 'pixi.js';
import type { VisibleResource } from '../../../resources/resourceTypes';
import { batched } from '../../utils/batchedGraphics';
import { canvasGrooveColor, canvasSurfaceColors } from '../../utils/canvasBadgeColors';
import { destroyTree } from '../../utils/destroyTree';
import { squareCorners } from '../../utils/squareCorners';
import { drawFlat, drawRing, UI_HAIRLINE } from '../../utils/uiParts';
import { GaugeFill } from './GaugeFill';
import { GAUGE_LOOK } from './gaugeLook';
import { barReading } from './barReading';
import { ARC, arcAngle, arcPoint, type RingArc } from './ringArc';

const TURN = Math.PI * 2;

/** One resource as a thin bar bent along the lower edge of its token's ring: a resting bar's look, without numbers. */
export class ResourceArcView {
  readonly view = new Container();
  private readonly base = batched(new Graphics());
  private readonly fill: GaugeFill;
  private readonly divisions = batched(new Graphics());
  private arc: RingArc = { radius: 1, start: 0, sweep: 0 };
  private points = 1;
  private lit: number | null = null;
  /** What the still parts were last drawn for. */
  private drawn = '';

  constructor(ticker: Ticker | null) {
    this.fill = new GaugeFill((g, from, to, color, alpha, thickness = 1) => this.paint(g, from, to, ARC.groove * thickness, color, alpha),
      (g, from, to, color, alpha) => this.paintShells(g, from, to, color, alpha), ticker);
    batched(this.fill.view);
    this.view.addChild(this.base, this.fill.view, this.divisions);
  }

  /** Shows `resource` along `arc`; `animate` moves the gauge there from what it shows. */
  update(resource: VisibleResource, arc: RingArc, animate: boolean): void {
    const reading = barReading(resource);
    this.arc = arc;
    this.points = reading.points ? resource.value.max : 1;
    this.drawStill();
    this.fill.set(reading, animate);
  }

  /** Has its rim in `color`, or, with null, in the theme's own. */
  light(color: number | null): void {
    if (this.lit === color) return;
    this.lit = color;
    this.drawStill();
  }

  destroy(): void {
    this.fill.destroy();
    destroyTree(this.view);
  }

  private drawStill(): void {
    const { face, border } = canvasSurfaceColors();
    const groove = canvasGrooveColor(true);
    const { radius, start, sweep } = this.arc;
    const key = `${radius}|${start}|${sweep}|${this.points}|${this.lit}|${face}|${border}|${groove}|${squareCorners()}`;
    if (key === this.drawn) return;
    this.drawn = key;
    this.base.clear();
    const rim = ARC.groove + 2 * ARC.rim;
    this.paint(this.base, 0, 1, rim, this.lit ?? border, 1);
    this.paint(this.base, 0, 1, rim - 2 * UI_HAIRLINE, this.lit ?? face, 1);
    this.paint(this.base, 0, 1, ARC.groove, groove, 1);
    this.divisions.clear();
    for (let i = 1; i < this.points; i++) {
      const angle = arcAngle(this.arc, i / this.points);
      const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
      const [inner, outer] = [radius - ARC.groove / 2, radius + ARC.groove / 2];
      this.divisions.moveTo(cos * inner, sin * inner).lineTo(cos * outer, sin * outer).stroke({ width: GAUGE_LOOK.division, color: face, cap: 'butt' });
    }
  }

  /** Paints the bar between two shares of it, `width` thick, its own two ends round. */
  private paint(g: Graphics, from: number, to: number, width: number, color: number, alpha: number): void {
    const { radius, sweep } = this.arc;
    drawRing(g, radius + width / 2, width, color, arcAngle(this.arc, to), ((to - from) * sweep) / TURN, alpha);
    // Two see-through shapes would show where they meet
    if (alpha < 1 || squareCorners()) return;
    for (const end of [0, 1]) {
      if (end === 0 ? from > 0 : to < 1) continue;
      const { x, y } = arcPoint(this.arc, end);
      drawFlat(g, { x: x - width / 2, y: y - width / 2, width, height: width }, color, { disc: true });
    }
  }

  /** The edges of the points just spent. */
  private paintShells(g: Graphics, from: number, to: number, color: number, alpha: number): void {
    const { radius, sweep } = this.arc;
    for (const edge of [radius + ARC.groove / 2, radius - ARC.groove / 2 + 0.5]) drawRing(g, edge, 0.5, color, arcAngle(this.arc, to), ((to - from) * sweep) / TURN, alpha);
  }
}
