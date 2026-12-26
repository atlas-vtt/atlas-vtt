import type { VisibleResource } from '../../../resources/resourceTypes';
import type { GaugeReading } from './GaugeFill';
import { gaugeColor, gaugeEndMark, gaugeLostColor } from './gaugeLook';
import { showsPoints } from './wheelGeometry';

/** What the bar of a resource shows, straight or along its token's ring. */
export function barReading({ definition, value }: VisibleResource): GaugeReading {
  // A static value fills its bar: there is no share of it to show
  const fixed = definition.direction === 'static';
  const points = !fixed && showsPoints(value.max);
  const color = gaugeColor(definition, value);
  const share = fixed ? 1 : value.max > 0 ? Math.max(0, Math.min(1, value.current / value.max)) : 0;
  return { share, color, lost: gaugeLostColor(definition), points, endMark: points ? null : gaugeEndMark(color) };
}
