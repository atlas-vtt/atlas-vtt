import { parseAnnotations, type SharedAnnotations } from './annotations.ts';
import { parseLevelFit, parseMapStretch, type SharedLevelFit, type SharedMapStretch } from './mapPlacement.ts';
import { isRecord } from './shape.ts';

/**
 * The drawings, texts and stamps on a map of the book, as the table shows them (`SharedAnnotations`):
 * in the scene's world, in which `stretch` and `fit` place the map's image as the scene message does
 * (neither for a map drawn as it is). None the GM hides, none the map's fog covers whole, and on a lit
 * map none of ground the player does not know. An older GM sends none.
 */
export interface BookMapDrawings {
  readonly told: SharedAnnotations;
  readonly stretch?: SharedMapStretch;
  readonly fit?: SharedLevelFit;
}

/** A map's drawings, as a field to spread: none where it names none, or none that can be read where they lie. */
export function drawingsField(value: unknown): { drawings?: BookMapDrawings } {
  if (!isRecord(value) || !isRecord(value.told)) return {};
  const told = parseAnnotations(value.told);
  const stretch = value.stretch === undefined ? undefined : parseMapStretch(value.stretch);
  const fit = value.fit === undefined ? undefined : parseLevelFit(value.fit);
  if (told === null || stretch === null || fit === null) return {};
  return { drawings: { told, ...(stretch !== undefined && { stretch }), ...(fit !== undefined && { fit }) } };
}
