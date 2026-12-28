import type { RemoteDrag } from '../marks/index.ts';
import type { Point } from '../movement/index.ts';
import type { SceneState } from './atlasView.ts';
import { mapTokens } from '../../tokens/offMap';
import { levelObjects } from '../../levels/levelObjects';

/** The rulers of the drags under way, by GM token id: the points each runs through. */
export type RulerPaths = ReadonlyMap<string, readonly Point[]>;

/** What the GM's own drag ruler measures (`DragRuler.path`): the token and its start, waypoints and landing. */
export interface GmRuler {
  readonly tokenId: string;
  readonly points: readonly Point[];
}

type RulerState = Pick<SceneState, 'objects' | 'grid' | 'levels' | 'viewedLevel'>;

/** Points closer than half a pixel are one, as Atlas's ruler takes them. */
const samePoint = (a: Point, b: Point): boolean => Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5;

/** A path as a ruler measures it, or null where all its points are one place: it then measures nothing. */
export function rulerPath(path: readonly Point[]): readonly Point[] | null {
  const landing = path.at(-1);
  return landing === undefined || path.every((point) => samePoint(point, landing)) ? null : path;
}

/**
 * The rulers of the drags under way on a scene: the GM's own (Atlas's drag ruler, which measures the
 * token taken alone) and the way of each player's drag the GM follows (`ways`: from where the token
 * was taken, through its corners, to the place it would land on now). A ruler whose points all lie on
 * its landing measures nothing and is left out.
 */
export function dragRulerPaths(state: RulerState, gm: GmRuler | null, ways: RulerPaths): Map<string, readonly Point[]> {
  const tokens = mapTokens(levelObjects(state));
  const paths = new Map<string, readonly Point[]>();
  if (gm !== null && tokens[gm.tokenId] !== undefined) paths.set(gm.tokenId, gm.points);
  for (const [tokenId, way] of ways) {
    const path = rulerPath(way);
    if (path !== null && !paths.has(tokenId) && tokens[tokenId] !== undefined) paths.set(tokenId, path);
  }
  return paths;
}

/** The rulers as the GM's overlay draws them: with each token's size and whether it snaps, by which it is measured. */
export function rulersToDraw(state: RulerState, paths: RulerPaths): RemoteDrag[] {
  const snaps = state.grid?.snapToGrid ?? true;
  return [...paths].flatMap(([tokenId, path]) => {
    const token = mapTokens(levelObjects(state))[tokenId];
    return token === undefined ? [] : [{ key: tokenId, path, cells: token.size || 1, snaps }];
  });
}

/** The rulers of the players' drags as the GM's overlay was last given them, given again only when they change. */
export class PlayerDragRulers {
  private readonly show: (drags: readonly RemoteDrag[]) => void;
  private shown = '[]';

  constructor(show: (drags: readonly RemoteDrag[]) => void) {
    this.show = show;
  }

  /** The ways of the players' drags under way on the scene as it is now. */
  update(state: RulerState, ways: RulerPaths): void {
    this.give(ways.size === 0 ? [] : rulersToDraw(state, dragRulerPaths(state, null, ways)));
  }

  /** No drag shows: another scene, or none. */
  clear(): void {
    this.give([]);
  }

  private give(drags: readonly RemoteDrag[]): void {
    const key = JSON.stringify(drags);
    if (key === this.shown) return;
    this.shown = key;
    this.show(drags);
  }
}
