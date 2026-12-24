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
/** The rim of a bar over the map is slimmer than its row on the panel: it is a mark there, not a control. */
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
/** On the panel it lies under its numbers. */
const PANEL_WELL: PartBox = { x: -PANEL.barWidth / 2, y: 7.7, width: PANEL.barWidth, height: 2.8 };
/** Width of the mark at a fill's end, in UI units, of which the panel's are twice as large on screen. */
const REST_MARK = 1.5;
const PANEL_MARK = 0.7;
/** The middle of the numbers, at rest and above the panel's gauge. */
const LABEL_Y = { rest: HEIGHT / 2, panel: 3.4 } as const;

/** A finger's row is twice as tall: its numbers and its gauge grow into it. */
const LARGE = { gauge: 3.55, label: 1.18, labelY: 2.7 } as const;

const mix = (a: number, b: number, share: number): number => a + (b - a) * share;

/**
 * One resource as a bar: a pill over the map at rest, and on the panel of a hovered or selected token
 * a slim gauge under "x / y". A whole maximum of a few points is divided into them, spent ones too.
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
    }, (g, from, to, color, alpha) => this.drawShells(g, from, to, gaugeShellInk(color), alpha), ticker, (beat) => this.label.setBeat(beat));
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

  /** Puts the bar's top edge at `top`, `panel` of the way (0 to 1) from a bar over the map, `restWidth` wide and `slim` of the way to the slimmer one, to a row of the panel, `large` of the way to a finger's. */
  place(top: number, panel: number, restWidth: number, slim: number, large: number): void {
    this.view.position.y = top;
    const rim = restingRim(restWidth, slim);
    if (panel === this.panel && large === this.large && rim.width === this.rest.width && rim.height === this.rest.height) return;
    this.panel = panel;
    this.large = large;
    this.rest = rim;
    const rest = wellOf(rim);
    const between = (key: keyof PartBox): number => mix(rest[key], key === 'height' ? mix(PANEL_WELL.height, LARGE.gauge, large) : PANEL_WELL[key], panel);
    this.well = { x: between('x'), y: between('y'), width: between('width'), height: between('height') };
    this.rim.alpha = 1 - panel;
    this.fill.markWidth = mix(REST_MARK / this.well.width, PANEL_MARK / this.well.width, panel);
    this.label.position.y = mix(LABEL_Y.rest, mix(LABEL_Y.panel, LARGE.labelY, large), panel);
    this.label.scale.set(mix(1, LARGE.label, large));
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
    for (let i = 1; i < this.points; i++) this.divisions.rect(well.x + step * i - GAUGE_LOOK.division / 2, well.y, GAUGE_LOOK.division, well.height).fill(face);
    if (this.points < 2 || step < GAUGE_LOOK.dotRoom) return;
    const ink = canvasBadgeColors().stroke;
    for (let i = this.points - this.spent; i < this.points; i++) {
      this.divisions.circle(well.x + step * (i + 0.5), well.y + well.height / 2, GAUGE_LOOK.dot).fill({ color: ink, alpha: GAUGE_LOOK.dotAlpha });
    }
  }

  /** The empty shells of the points between two shares: what was just spent. */
  private drawShells(g: Graphics, from: number, to: number, color: number, alpha: number): void {
    const { well, points } = this;
    const step = well.width / points;
    for (let i = Math.round(from * points); i < Math.round(to * points); i++) {
      const inset = GAUGE_LOOK.division / 2 + 0.3;
      g.rect(well.x + step * i + inset, well.y + 0.3, step - 2 * inset, well.height - 0.6).stroke({ width: 0.6, color, alpha });
    }
  }
}
