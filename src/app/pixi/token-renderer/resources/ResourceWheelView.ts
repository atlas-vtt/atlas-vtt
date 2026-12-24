import { Container, Graphics, type Text, type Ticker } from 'pixi.js';
import type { VisibleResource } from '../../../resources/resourceTypes';
import { createResourceNumber, inkNumber, NUMBER_BEAT, RESOURCE_NUMBER_SCALE } from '../../ResourceBarLabel';
import { batched } from '../../utils/batchedGraphics';
import { canvasBadgeColors, canvasGrooveColor, canvasSurfaceColors } from '../../utils/canvasBadgeColors';
import { destroyTree } from '../../utils/destroyTree';
import { drawRaisedDisc, drawRing } from '../../utils/uiParts';
import { GaugeFill } from './GaugeFill';
import { gaugeColor, gaugeEndMark, gaugeKeyColor, gaugeLostColor, gaugeShellInk, GAUGE_LOOK } from './gaugeLook';
import { WHEEL_SIZE, WHEEL_START, wheelGauge, type WheelGauge } from './wheelGeometry';

/** The ring gauge lies inside the rim, its well a groove round the number. */
const WELL_RADIUS = WHEEL_SIZE / 2 - GAUGE_LOOK.rim;
/** Width of the ring gauge, in UI units. */
const RING_WIDTH = 2.1;
/** A value without a maximum has no gauge: a thin ring in its colour says whose it is. */
const KEY_RING = { width: 1, inset: 0.6 } as const;
/** Width the number may take in the ring's middle, and about what one digit of it takes, in UI units. */
const NUMBER_ROOM = 11.8;
const DIGIT_WIDTH = 3.5;
const TURN = Math.PI * 2;

/**
 * One resource as a wheel in the gauges' look: a ring gauge filled flat in the resource's colour, and
 * the current value in its middle, on the theme's own face.
 */
export class ResourceWheelView {
  readonly view = new Container();
  /** The rim, the well and the empty ring. */
  private readonly base = batched(new Graphics());
  private readonly fill: GaugeFill;
  /** The lines between points. */
  private readonly divisions = batched(new Graphics());
  private readonly text: Text = createResourceNumber();
  /** The number's scale at rest, which its beat starts from. */
  private textScale = RESOURCE_NUMBER_SCALE;
  private numberShare = 1;
  private points = 0;
  private drawnBase = '';
  private drawnDivisions = '';

  constructor(ticker: Ticker | null) {
    this.fill = new GaugeFill((g, from, to, color, alpha, thickness = 1) => drawRing(g, WELL_RADIUS - (RING_WIDTH * (1 - thickness)) / 2, RING_WIDTH * thickness, color, WHEEL_START + from * TURN, to - from, alpha),
      (g, from, to, color, alpha) => this.drawShells(g, from, to, gaugeShellInk(color), alpha), ticker, (beat) => this.text.scale.set(this.textScale * this.numberShare * (1 + NUMBER_BEAT * beat)));
    batched(this.fill.view);
    this.text.anchor.set(0.5);
    this.view.addChild(this.base, this.fill.view, this.divisions, this.text);
  }

  /** Shows `resource` centred on (`x`, `y`); `animate` moves the gauge there from what it shows. */
  update({ definition, value }: VisibleResource, x: number, y: number, animate: boolean): void {
    this.view.position.set(x, y);
    const fixed = definition.direction === 'static';
    const label = String(fixed ? value.max : value.current);
    this.textScale = RESOURCE_NUMBER_SCALE * Math.min(1, NUMBER_ROOM / (DIGIT_WIDTH * label.length));
    if (this.text.text !== label) this.text.text = label;
    inkNumber(this.text);
    this.text.scale.set(this.textScale * this.numberShare);
    const color = gaugeColor(definition, value);
    this.drawBase(fixed ? color : null);
    this.fill.view.visible = !fixed;
    const gauge: WheelGauge = (fixed ? null : wheelGauge(value)) ?? { share: 0, end: 0, ticks: [] };
    this.points = gauge.ticks.length;
    this.drawDivisions(gauge.ticks, this.points - (this.points > 0 ? value.current : 0));
    this.fill.set({ share: gauge.share, color, lost: gaugeLostColor(definition), points: this.points > 0, endMark: this.points > 0 ? null : gaugeEndMark(color) }, animate);
  }

  /** Writes its number at `share` of its size: beside a finger's panel the wheel grows, its number less, so hit points stay the loudest. */
  setNumberShare(share: number): void {
    if (this.numberShare === share) return;
    this.numberShare = share;
    this.text.scale.set(this.textScale * share);
  }

  setResolution(resolution: number): void {
    if (this.text.resolution !== resolution) this.text.resolution = resolution;
  }

  destroy(): void {
    this.fill.destroy();
    destroyTree(this.view);
  }

  /** The rim and the empty ring, or only a thin ring in `key`'s colour for a value that has no maximum. */
  private drawBase(key: number | null): void {
    const { face, border } = canvasSurfaceColors();
    const groove = canvasGrooveColor();
    const drawn = `${key}|${face}|${border}|${groove}`;
    if (drawn === this.drawnBase) return;
    this.drawnBase = drawn;
    this.base.clear();
    drawRaisedDisc(this.base, WHEEL_SIZE / 2);
    if (key === null) drawRing(this.base, WELL_RADIUS, RING_WIDTH, groove);
    else drawRing(this.base, WELL_RADIUS - KEY_RING.inset, KEY_RING.width, gaugeKeyColor(key));
  }

  /** The empty shells of the points between two shares: what was just spent. */
  private drawShells(g: Graphics, from: number, to: number, color: number, alpha: number): void {
    drawRing(g, WELL_RADIUS - 0.2, 0.6, color, WHEEL_START + from * TURN, to - from, alpha);
    drawRing(g, WELL_RADIUS - RING_WIDTH + 0.8, 0.6, color, WHEEL_START + from * TURN, to - from, alpha);
  }

  /** The gaps between the points, at `angles`, and a dot in each of the last `spent`. */
  private drawDivisions(angles: readonly number[], spent: number): void {
    const color = canvasSurfaceColors().face;
    const ink = canvasBadgeColors().stroke;
    const key = `${angles.length}|${spent}|${color}|${ink}`;
    if (key === this.drawnDivisions) return;
    this.drawnDivisions = key;
    this.divisions.clear();
    for (const angle of angles) {
      const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
      this.divisions
        .moveTo(cos * (WELL_RADIUS - RING_WIDTH - 0.1), sin * (WELL_RADIUS - RING_WIDTH - 0.1))
        .lineTo(cos * (WELL_RADIUS + 0.1), sin * (WELL_RADIUS + 0.1))
        .stroke({ width: GAUGE_LOOK.division, color, cap: 'butt' });
    }
    const middle = WELL_RADIUS - RING_WIDTH / 2;
    for (let i = angles.length - spent; i < angles.length; i++) {
      const angle = WHEEL_START + ((i + 0.5) / angles.length) * TURN;
      this.divisions.circle(Math.cos(angle) * middle, Math.sin(angle) * middle, GAUGE_LOOK.dot).fill({ color: ink, alpha: GAUGE_LOOK.dotAlpha });
    }
  }
}
