import { ART_UNITS, type Erasures } from '../online/protocol/erasures';

/** A tap needs a short segment for round caps: Canvas may discard a zero-length line. */
export const erasurePath = (stroke: readonly number[]): string =>
  `M${stroke[1]} ${stroke[2]}${stroke.length === 3 ? 'h0.1' : 'L' + stroke.slice(3).join(' ')}`;

export function erasureMask(strokes: Erasures): string {
  const paths = strokes.map((stroke) => `<path stroke-width="${2 * stroke[0]!}" d="${erasurePath(stroke)}"/>`).join('');
  const rect = `x="-${ART_UNITS / 2}" y="-${ART_UNITS / 2}" width="${ART_UNITS}" height="${ART_UNITS}"`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-${ART_UNITS / 2} -${ART_UNITS / 2} ${ART_UNITS} ${ART_UNITS}"><mask id="keep"><rect ${rect} fill="white"/><g stroke="black" stroke-linecap="round" stroke-linejoin="round" fill="none">${paths}</g></mask><rect ${rect} mask="url(#keep)"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
