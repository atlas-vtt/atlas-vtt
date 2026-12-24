import { Container, Graphics, type Ticker } from 'pixi.js';
import { barDimensions } from '../../../styles/designTokens';
import type { VisibleResource } from '../../../resources/resourceTypes';
import { ResourceBarLabel } from '../../ResourceBarLabel';
import { canvasBadgeColors, canvasGrooveColor, canvasSurfaceColors } from '../../utils/canvasBadgeColors';
import { destroyTree } from '../../utils/destroyTree';
import { squareCorners } from '../../utils/squareCorners';
import { drawFlat, drawRaised, type PartBox } from '../../utils/uiParts';
import { PANEL } from '../hud/panelSize';
import { GaugeFill } from './GaugeFill';
import { gaugeColor, gaugeEndMark, gaugeLostColor, gaugeShellInk, GAUGE_LOOK } from './gaugeLook';
import { showsPoints } from './wheelGeometry';

const { width: WIDTH, height: HEIGHT } = barDimensions.token;
const mix = (a: number, b: number, share: number): number => a + (b - a) * share;

/** A resting bar is slimmer than its place: it is a mark there, not a control. */
const REST_HEIGHT = 8.5;
/** And slimmer still where it lies on its token's art, because another token stands right below. */
const SLIM_HEIGHT = 6.5;

/** A bar at rest: its rim over the map, `slim` of the way (0 to 1) to the slimmer one. */
function restingRim(width: number, slim: number): PartBox {
  const height = REST_HEIGHT + (SLIM_HEIGHT - REST_HEIGHT) * slim;
  return { x: -width / 2, y: (HEIGHT - height) / 2, width, height };
}
/** The gauge inside its rim. */
const wellOf = ({ x, y, width, height }: PartBox): PartBox => ({ x: x + GAUGE_LOOK.rim, y: y + GAUGE_LOOK.rim, width: width - 2 * GAUGE_LOOK.rim, height: height - 2 * GAUGE_LOOK.rim });
/** The bar on a panel, which has no rim, for the panel is its surface; `large` of the way to a finger's. */
function panelWell(large: number): PartBox {
  const height = mix(PANEL.row, PANEL.largeBar, large);
  return { x: -PANEL.barWidth / 2, y: (PANEL.row - height) / 2, width: PANEL.barWidth, height };
}
/** Width of the mark at a fill's end, in UI units, of which the panel's are twice as large on screen. */
const REST_MARK = 1.5;
const PANEL_MARK = 0.8;
/** How much larger a finger's bar writes its numbers. */
const LARGE_LABEL = 1.18;
/** How strongly a point just spent glows on there. */
const EMBERS = 0.55;
/** On the panel points are parted by notches at its edges, this share of its height each: a line through the middle would cross the numbers. */
const NOTCH = 0.24;

/**
 * One resource as a bar: a slim pill over the map at rest, and on the panel of a hovered or selected token
 * a larger one with "x / y" in it. A whole maximum of a few points is divided into them, spent ones too.
 */
export class ResourceBarView {
  readonly view = new Container();
  private readonly rim = new Graphics();
  private readonly track = new Graphics();
  private readonly fill: GaugeFill;
  private readonly divisions = new Graphics();
  private readonly label = new ResourceBarLabel();
  private rest = restingRim(WIDTH, 0);
  private well = wellOf(this.rest);
  private panel = 0;
  private large = 0;
  private points = 1;
  /** How many of the points are empty. */
  private spent = 0;
  /** What the still parts were last drawn for. */
  private drawn = '';

  constructor(ticker: Ticker | null) {
    this.fill = new GaugeFill((g, from, to, color, alpha, thickness = 1) => {
      const { x, y, width, height } = this.well;
      drawFlat(g, { x, y: y + (height * (1 - thickness)) / 2, width, height: height * thickness }, color, { alpha, from: from * width, to: to * width });
    }, (g, from, to, color, alpha) => this.drawShells(g, from, to, this.panel > 0.5 ? color : gaugeShellInk(color), alpha), ticker, (beat) => this.label.setBeat(beat));
    this.fill.markWidth = REST_MARK / this.well.width;
    this.label.alpha = 0;
    this.view.addChild(this.rim, this.track, this.fill.view, this.divisions, this.label);
  }

  /** Shows `resource`; `animate` moves the gauge there from what it shows. */
  update({ definition, value }: VisibleResource, animate: boolean): void {
    // A static value fills its bar: there is no share of it to show
    const fixed = definition.direction === 'static';
    const points = !fixed && showsPoints(value.max);
    this.points = points ? value.max : 1;
    const color = gaugeColor(definition, value);
    this.spent = fixed ? 0 : this.points - (points ? value.current : this.points);
    this.drawStill();
    this.fill.set({ share: fixed ? 1 : value.current / value.max, color, lost: gaugeLostColor(definition), points, endMark: points ? null : gaugeEndMark(color) }, animate);
    if (fixed) this.label.setFixed(value.max);
    else this.label.setValue(value);
  }

  /** Puts the bar's top edge at `top`, `panel` of the way (0 to 1) from a bar over the map, `restWidth` wide and `slim` of the way to the slimmer one, to that on the panel, `large` of the way to a finger's. */
  place(top: number, panel: number, restWidth: number, slim: number, large: number): void {
    this.view.position.y = top;
    const rim = restingRim(restWidth, slim);
    if (panel === this.panel && large === this.large && rim.width === this.rest.width && rim.height === this.rest.height) return;
    this.panel = panel;
    this.large = large;
    this.rest = rim;
    const rest = wellOf(rim);
    const open = panelWell(large);
    const between = (key: keyof PartBox): number => mix(rest[key], open[key], panel);
    this.well = { x: between('x'), y: between('y'), width: between('width'), height: between('height') };
    this.rim.alpha = 1 - panel;
    this.fill.markWidth = mix(REST_MARK, PANEL_MARK, panel) / this.well.width;
    this.fill.numbered = panel;
    this.label.position.y = this.well.y + this.well.height / 2;
    this.label.scale.set(mix(1, LARGE_LABEL, large));
    this.label.alpha = panel;
    this.drawStill();
    this.fill.repaint();
  }

  setResolution(resolution: number): void {
    this.label.setResolution(resolution);
  }

  destroy(): void {
    this.fill.destroy();
    destroyTree(this.view);
  }

  private drawStill(): void {
    const { face, border } = canvasSurfaceColors();
    const groove = canvasGrooveColor(this.panel < 0.5);
    const key = `${this.panel}|${this.large}|${this.rest.width}|${this.rest.height}|${this.points}|${this.spent}|${squareCorners()}|${face}|${border}|${groove}`;
    if (key === this.drawn) return;
    this.drawn = key;
    const { well } = this;
    this.rim.clear();
    drawRaised(this.rim, this.rest);
    this.track.clear();
    drawFlat(this.track, well, groove);
    this.divisions.clear();
    const step = well.width / this.points;
    const notch = well.height * mix(0.5, NOTCH, this.panel);
    for (let i = 1; i < this.points; i++) {
      for (const y of [well.y, well.y + well.height - notch]) this.divisions.rect(well.x + step * i - GAUGE_LOOK.division / 2, y, GAUGE_LOOK.division, notch).fill(face);
    }
    // The dots give way to the numbers
    if (this.points < 2 || step < GAUGE_LOOK.dotRoom || this.panel === 1) return;
    const ink = canvasBadgeColors().stroke;
    for (let i = this.points - this.spent; i < this.points; i++) {
      this.divisions.circle(well.x + step * (i + 0.5), well.y + well.height / 2, GAUGE_LOOK.dot).fill({ color: ink, alpha: GAUGE_LOOK.dotAlpha * (1 - this.panel) });
    }
  }

  /** The points between two shares, just spent: empty shells, or on the panel, under the numbers, what glows on of them. */
  private drawShells(g: Graphics, from: number, to: number, color: number, alpha: number): void {
    const { well, points } = this;
    if (this.panel > 0.5) {
      drawFlat(g, well, color, { alpha: alpha * EMBERS, from: from * well.width, to: to * well.width });
      return;
    }
    const step = well.width / points;
    for (let i = Math.round(from * points); i < Math.round(to * points); i++) {
      const inset = GAUGE_LOOK.division / 2 + 0.3;
      g.rect(well.x + step * i + inset, well.y + 0.3, step - 2 * inset, well.height - 0.6).stroke({ width: 0.6, color, alpha });
    }
  }
}
