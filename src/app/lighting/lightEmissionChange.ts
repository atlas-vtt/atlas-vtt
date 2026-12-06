import type { LightEmission } from '../types/lightingTypes';

/**
 * What an edit changed of a light's emission: the fields it set, and those it took away as
 * undefined. The light popover edits several selected lights with it, so each keeps the fields
 * the edit did not touch.
 */
export type EmissionChange = { readonly [Field in keyof LightEmission]?: LightEmission[Field] | undefined };

/** What a light glowing from an area does not have (`LightSource.area`): a beam and a flame. */
const NOT_ON_SURFACES: ReadonlySet<string> = new Set(['angle', 'innerAngle', 'sourceRadius']);

/** The fields of an emission, as its keys name them. */
function fieldsOf(value: EmissionChange): Array<keyof LightEmission> {
  return Object.keys(value) as Array<keyof LightEmission>;
}

/**
 * The fields that differ from `before` to `after`, with their values in `after`. A range set past
 * the other pushes it along (`withEmissionValue`); that push is no change of its own, since each
 * light pushes its own range as far as it needs (`withEmissionChange`).
 */
export function emissionChange(before: LightEmission, after: LightEmission): EmissionChange {
  const change: EmissionChange = {};
  for (const field of new Set([...fieldsOf(before), ...fieldsOf(after)])) {
    if (before[field] !== after[field]) Object.assign(change, { [field]: after[field] });
  }
  if (fieldsOf(change).length !== 2 || !('bright' in change) || !('dim' in change) || after.bright !== after.dim) return change;
  if (before.dim < after.bright) return { bright: after.bright };
  if (before.bright > after.dim) return { dim: after.dim };
  return change;
}

/**
 * `emission` with `change` made: a field set to undefined is taken away. Dim never ends below
 * bright: a change of one range alone takes the other along, as the popover's own fields do.
 * A light glowing from an area (`surface`) takes no beam or flame.
 */
export function withEmissionChange(emission: LightEmission, change: EmissionChange, surface = false): LightEmission {
  const next: LightEmission = { ...emission };
  for (const field of fieldsOf(change)) {
    if (surface && NOT_ON_SURFACES.has(field)) continue;
    const value = change[field];
    if (value === undefined) Reflect.deleteProperty(next, field);
    else Object.assign(next, { [field]: value });
  }
  if ('bright' in change && !('dim' in change) && next.dim < next.bright) next.dim = next.bright;
  if ('dim' in change && !('bright' in change) && next.bright > next.dim) next.bright = next.dim;
  return next;
}
