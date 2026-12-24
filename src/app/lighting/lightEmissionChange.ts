import type { LightEmission } from '../types/lightingTypes';

/**
 * What an edit changes of a light's emission: the fields it sets, and those it takes away as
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
 * The fields of an emission one control of the light popover sets: a colour, a range, the beam.
 * A preset sets the whole emission (`'whole'`). A range set past the other pushes it along
 * (`withEmissionValue`) without naming it, since each light pushes its own range as far as it
 * needs (`withEmissionChange`).
 */
export type EmissionFields = readonly (keyof LightEmission)[] | 'whole';

/**
 * What an edit that set `fields` to their values in `next` changes of `current`, another light's
 * emission: also where that light already had a value, and a field `next` does not have is taken
 * away. The whole emission takes away every field of `current` that `next` does not have.
 */
export function emissionChange(current: LightEmission, next: LightEmission, fields: EmissionFields): EmissionChange {
  const named = fields === 'whole' ? new Set([...fieldsOf(current), ...fieldsOf(next)]) : fields;
  const change: EmissionChange = {};
  for (const field of named) Object.assign(change, { [field]: next[field] });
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
