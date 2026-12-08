import type { Viewport } from 'pixi-viewport';
import type { Box } from '../../vision/polygonBounds';
import type { TesseraView } from '../mosaicCanvas/levelOfDetail';
import { CULL_MARGIN, grownBox, serves } from '../utils/shownView';

const boxOf = ({ rect }: TesseraView): Box => ({ minX: rect.x, minY: rect.y, maxX: rect.x + rect.width, maxY: rect.y + rect.height });
const holds = (outer: Box, inner: Box): boolean => inner.minX >= outer.minX && inner.minY >= outer.minY && inner.maxX <= outer.maxX && inner.maxY <= outer.maxY;

/**
 * The parts of the world the pictures of a map show: the view's own camera, and every region
 * asked for (the player window's frame), each grown by the view culler's margin. `changed` is
 * told them when a region comes or goes, and when the camera leaves its part or zooms in far
 * within it, by the rule the view's culler draws tokens by (`serves`): a pan inside the part
 * draws and hides nothing. `whole` says that the picture is rendered at once and must lack
 * nothing. The camera moves without a word (`moveCenter`, `setZoom`, a glide), so whoever owns
 * this calls `look` in the frame's tick. Null tells that everything shows: before the camera can
 * be read, and for a picture of the whole scene.
 */
export class PictureViews {
  private readonly regions = new Set<TesseraView>();
  private told: readonly Box[] | null = null;
  /** A region came or went since the pictures were last told. */
  private stale = true;

  constructor(private readonly viewport: Viewport, private readonly changed: (views: readonly Box[] | null, whole: boolean) => void) {}

  /** Reads the camera, and tells the pictures their parts anew where a region came or went, or the camera's part no longer serves it. */
  look(): void {
    const { x, y, scale, screenWidth, screenHeight } = this.viewport;
    const zoom = Math.abs(scale.x);
    if (!(zoom > 0) || !(screenWidth > 0) || !(screenHeight > 0)) {
      this.stale = false;
      if (this.told !== null) this.tell(null);
      return;
    }
    const left = -x / zoom;
    const top = -y / zoom;
    const camera = { minX: left, minY: top, maxX: left + screenWidth / zoom, maxY: top + screenHeight / zoom };
    if (!this.stale && this.told !== null && serves(this.told[0] ?? null, camera)) return;
    this.stale = false;
    this.tell([camera, ...[...this.regions].map(boxOf)].map((box) => grownBox(box, { share: CULL_MARGIN })));
  }

  /** A picture rendered with a camera of its own shows `region`, until the returned function is called. */
  addRegion(region: TesseraView): () => void {
    this.regions.add(region);
    this.stale = true;
    return (): void => {
      if (this.regions.delete(region)) this.stale = true;
    };
  }

  /**
   * Shows all of what `picture` shows for a render that follows at once, and all of the scene for
   * null; the returned function puts back what was shown. Nothing changes where the pictures told
   * already show it: a players' frame is one of them, and is drawn as they are.
   */
  showFor(picture: TesseraView | null): () => void {
    const before = this.told;
    const box = picture ? boxOf(picture) : null;
    if (before && box && before.some((shown) => holds(shown, box))) return () => undefined;
    this.changed(before && box ? [...before, box] : null, true);
    return (): void => this.changed(this.told, false);
  }

  private tell(told: readonly Box[] | null): void {
    this.told = told;
    this.changed(told, false);
  }
}
