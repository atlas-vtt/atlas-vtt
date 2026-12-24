import { Graphics, Matrix, type Texture } from 'pixi.js';
import { canvasBadgeTheme } from '../../utils/canvasBadgeColors';

/** In UI units: the art's disc and the selection's colour round it. */
const LOOK = { radius: 3.55, rim: 0.45 } as const;
const REACH = LOOK.radius + LOOK.rim;
/** From the portrait to the name after it. */
const GAP = 2.2;
/** What it takes before a name. */
export const PORTRAIT_ROOM = 2 * REACH + GAP;

/**
 * A token's art, small, on its own panel: where others stand between the two, it says whose hit points
 * these are, which nothing that points across the others could.
 */
export class OwnerPortrait {
  readonly view = new Graphics({ label: 'hudPortrait', visible: false });
  private art: Texture | null = null;
  private accent = -1;

  /** Shows `art` before a name that begins at `nameLeft`, or alone in the middle where there is none; `y` is the row's middle, `accent` the colour round it. */
  show(art: Texture, y: number, nameLeft: number | null, accent = canvasBadgeTheme().accent): void {
    this.view.visible = true;
    this.view.position.set(nameLeft === null ? 0 : nameLeft - GAP - REACH, y);
    if (art === this.art && accent === this.accent) return;
    this.letGo();
    this.art = art;
    this.accent = accent;
    // The art may be freed or changed while the panel is open
    art.once('destroy', this.letGo);
    art.source.once('destroy', this.letGo);
    const scale = (2 * LOOK.radius) / Math.min(art.width, art.height);
    this.view.circle(0, 0, REACH).fill(accent).circle(0, 0, LOOK.radius)
      .fill({ texture: art, textureSpace: 'global', matrix: new Matrix(scale, 0, 0, scale, (-art.width * scale) / 2, (-art.height * scale) / 2) });
  }

  hide(): void {
    this.view.visible = false;
    if (this.art) this.letGo();
  }

  private readonly letGo = (): void => {
    this.art?.off('destroy', this.letGo);
    this.art?.source?.off('destroy', this.letGo);
    this.art = null;
    if (!this.view.destroyed) this.view.clear();
  };

  destroy(): void {
    this.letGo();
  }
}
