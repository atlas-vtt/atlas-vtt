import { Container, Graphics, Text } from 'pixi.js';
import { mixColor } from '../../../styles/designTokens';
import { resourceColor } from '../../../resources/resourceColors';
import type { VisibleResource } from '../../../resources/resourceTypes';
import { createResourceNumber, RESOURCE_NUMBER_SCALE } from '../../ResourceBarLabel';
import { batched } from '../../utils/batchedGraphics';
import { canvasSurfaceColors, canvasWellColor } from '../../utils/canvasBadgeColors';
import { destroyTree } from '../../utils/destroyTree';
import { discBox, drawFlat, drawRaisedDisc, drawRing } from '../../utils/uiParts';
import { colorNumber, GAUGE_LOOK } from './gaugeLook';
import { WHEEL_SIZE, WHEEL_START, wheelGauge, type WheelGauge } from './wheelGeometry';

/** The well inside the rim: the ring gauge runs along its edge. */
const WELL_RADIUS = WHEEL_SIZE / 2 - GAUGE_LOOK.rim;
/** Width of the ring gauge, in UI units. */
const RING_WIDTH = 2.8;
/** How far the ring's empty part stands out from the well: the number lies in the middle of a quiet ring, not of a hole. */
const EMPTY_RING = 0.12;
/** Characters that fit across the ring's hole at full size. */
const FULL_SIZE_CHARACTERS = 2;

/**
 * One resource as a wheel in the gauges' look: a ring gauge along the edge of its well, filled flat
 * in the resource's colour, and the current value in its middle.
 */
export class ResourceWheelView {
  readonly view = new Container();
  private readonly ring = batched(new Graphics());
  private readonly text: Text = createResourceNumber();
  private drawn = '';

  constructor() {
    this.text.anchor.set(0.5);
    this.view.addChild(this.ring, this.text);
  }

  /** Shows `resource` centred on (`x`, `y`). */
  update({ definition, value }: VisibleResource, x: number, y: number): void {
    this.view.position.set(x, y);
    const fixed = definition.direction === 'static';
    const label = String(fixed ? value.max : value.current);
    if (this.text.text !== label) this.text.text = label;
    this.text.scale.set(RESOURCE_NUMBER_SCALE * Math.min(1, FULL_SIZE_CHARACTERS / label.length));

    const color = resourceColor(definition, value);
    const { face, border } = canvasSurfaceColors();
    const key = `${color}|${value.current}|${value.max}|${definition.direction}|${face}|${border}|${canvasWellColor()}`;
    if (key === this.drawn) return;
    this.drawn = key;
    // A static value is a whole ring around its number: nothing of it is spent, and it has no points to divide
    this.draw(colorNumber(color), fixed ? { share: 1, end: 0, ticks: [] } : wheelGauge(value));
  }

  setResolution(resolution: number): void {
    if (this.text.resolution !== resolution) this.text.resolution = resolution;
  }

  destroy(): void {
    destroyTree(this.view);
  }

  private draw(color: number, gauge: WheelGauge | null): void {
    const { ring } = this;
    const well = canvasWellColor();
    ring.clear();
    drawRaisedDisc(ring, WHEEL_SIZE / 2);
    drawFlat(ring, discBox(WELL_RADIUS), well, { disc: true });
    drawRing(ring, WELL_RADIUS, RING_WIDTH, mixColor(well, 0xffffff, EMPTY_RING));
    if (!gauge) return;
    drawRing(ring, WELL_RADIUS, RING_WIDTH, color, WHEEL_START, gauge.share);
    for (const angle of gauge.ticks) {
      const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
      ring
        .moveTo(cos * (WELL_RADIUS - RING_WIDTH), sin * (WELL_RADIUS - RING_WIDTH))
        .lineTo(cos * WELL_RADIUS, sin * WELL_RADIUS)
        .stroke({ width: GAUGE_LOOK.division, color: well, cap: 'butt' });
    }
  }
}
