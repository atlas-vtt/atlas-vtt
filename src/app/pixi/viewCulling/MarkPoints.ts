import type { Point } from '../../types/visionTypes';
import { BoxIndex } from './boxIndex';
import type { CulledKind, ViewCuller } from './ViewCuller';

/** The side of the index's cells in world pixels. */
const CELL = 256;

export interface MarkPointsDeps {
  /** Draws mark `id`, or leaves it out. */
  cull(id: string, culled: boolean): void;
  /** How far a mark is drawn around its point, in world pixels, once the view is zoomed out `zoomOut` times from now. */
  reach(zoomOut: number): number;
  /** Marks were drawn or left out. */
  culled?(): void;
}

/**
 * Marks of the GM's canvas filed by the point they stand on, which keep their size on screen
 * (pins and their names, light markers): a pointer finds those near a point, and the view's
 * culler draws only those whose drawing may reach the view.
 */
export class MarkPoints {
  private readonly index = new BoxIndex<string>(CELL);
  private kind: CulledKind | null = null;

  constructor(private readonly deps: MarkPointsDeps) {}

  /** Mark `id` stands at `point` now, new or moved. */
  set(id: string, { x, y }: Point): void {
    const box = { minX: x, minY: y, maxX: x, maxY: y };
    this.index.set(id, box);
    this.kind?.placed(id, box);
  }

  delete(id: string): void {
    if (this.index.delete(id)) this.kind?.removed(id);
  }

  clear(): void {
    this.index.clear();
    this.kind?.cleared();
  }

  /** The marks standing within `radius` of `point` along each axis, in no set order: whoever asks measures the distance. */
  near({ x, y }: Point, radius: number): string[] {
    return this.index.touching({ minX: x - radius, minY: y - radius, maxX: x + radius, maxY: y + radius });
  }

  /** Lets `culler` draw only the marks the GM's camera may show, until the returned function draws them all again. */
  cullWith(culler: ViewCuller): () => void {
    this.kind?.release();
    const kind = culler.track({
      drawnIn: 'canvas',
      touching: (box) => this.index.touching(box),
      keys: () => this.index.keys(),
      cull: (id, culled) => this.deps.cull(id, culled),
      reach: (zoomOut) => this.deps.reach(zoomOut),
      culled: () => this.deps.culled?.(),
    });
    this.kind = kind;
    return (): void => {
      if (this.kind !== kind) return;
      this.kind = null;
      kind.release();
    };
  }
}
