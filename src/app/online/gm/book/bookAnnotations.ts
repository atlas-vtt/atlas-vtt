import type { BookMapDrawings, SharedAnnotations, SharedMapPlacement } from '../../protocol/index.ts';
import type { Annotation } from '../../../annotations/annotationTypes';
import { fogCoverage, type FogCoverage } from '../../../fog/fogCoverage';
import type { DrawingStroke, TextElement } from '../../../types';
import type { Point } from '../../../types/visionTypes';
import { samplePoints } from '../knownOnMap.ts';
import { sharedAnnotations } from '../mapLayerInputs.ts';

/** The drawings and texts of a floor as its scene file has them, and where the floor's image lies in their world. */
export interface MapAnnotations {
  readonly drawings: Readonly<Record<string, DrawingStroke>>;
  readonly texts: Readonly<Record<string, TextElement>>;
  readonly placement: SharedMapPlacement;
}

/** What of drawings and texts the maps of one book carry together, so a drawn-over world stays a message a phone reads at once. */
export const MAX_BOOK_DRAWINGS = 800;
export const MAX_BOOK_TEXTS = 300;
export const MAX_BOOK_DRAWING_POINTS = 60_000;

const NO_FOG: FogCoverage = fogCoverage({});

/** How `viewer` sees a map its drawings are told by: what fog covers, and where the map shows to them at all. */
export interface AnnotationView {
  /** What the map's fog covers; none for a map without fog, null where it covers all of it. */
  readonly covered: FogCoverage | null | undefined;
  /** Whether the map shows to the viewer at a point; none where it shows wherever no fog lies. */
  readonly shows?: (point: Point) => boolean;
}

/**
 * The drawings, texts and stamps on the maps of one book as a player is told them, by the table's own
 * rule (`toldAnnotationLists`): none the GM hides, none fog covers whole, and on a map the player does
 * not see all of, only what shows at one of the places the table asks about (`samplePoints`), another
 * player's too: here nobody changes a drawing, so nobody need be told of one they cannot
 * see. The maps share the book's room, the world map first: what is past it is left out.
 */
export class DrawingRoom {
  private drawings = MAX_BOOK_DRAWINGS;
  private texts = MAX_BOOK_TEXTS;
  private points = MAX_BOOK_DRAWING_POINTS;

  /** What `annotations` tells the viewer, as a field to spread; none where it tells nothing. */
  take(annotations: MapAnnotations | undefined, { covered, shows }: AnnotationView): { drawings?: BookMapDrawings } {
    if (annotations === undefined || covered === null) return {};
    const { drawings, texts, placement: { stretch, fit } } = annotations;
    const known = shows === undefined ? {} : { known: (annotation: Annotation) => samplePoints(annotation).some(shows) };
    const told = this.within(sharedAnnotations(drawings, texts, covered ?? NO_FOG, known));
    if (told.drawings.length + told.texts.length + (told.onMap?.drawings.length ?? 0) + (told.onMap?.texts.length ?? 0) === 0) return {};
    return { drawings: { told, ...(stretch !== undefined && { stretch }), ...(fit !== undefined && { fit }) } };
  }

  /** What of `told` there is room for yet, which is taken. */
  private within(told: SharedAnnotations): SharedAnnotations {
    const lists = ({ drawings, texts }: Pick<SharedAnnotations, 'drawings' | 'texts'>): Pick<SharedAnnotations, 'drawings' | 'texts'> => ({
      drawings: drawings.filter((drawing) => {
        const points = (drawing.points.length + (drawing.holes ?? []).reduce((sum, ring) => sum + ring.length, 0)) / 2;
        if (this.drawings === 0 || points > this.points) return false;
        this.drawings -= 1;
        this.points -= points;
        return true;
      }),
      texts: texts.filter(() => this.texts > 0 && (this.texts -= 1) >= 0),
    });
    const above = lists(told);
    return told.onMap === undefined ? above : { ...above, onMap: lists(told.onMap) };
  }
}
