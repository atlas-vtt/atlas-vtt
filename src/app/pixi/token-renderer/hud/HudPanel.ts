import { Container, Graphics } from 'pixi.js';
import { canvasSurfaceColors } from '../../utils/canvasBadgeColors';
import { squareCorners } from '../../utils/squareCorners';
import { drawRaised, type PartBox } from '../../utils/uiParts';
import { PANEL } from './panelSize';

/** The surface under the name and bars of a hovered or selected token: an Atlas panel, small. */
export class HudPanel {
  readonly view = new Container({ label: 'hudPanel', visible: false });
  private readonly surface = new Graphics();
  private drawn = '';

  constructor() {
    this.view.addChild(this.surface);
  }

  /** Lies over `box`, `share` of the way there (0 to 1); null for a token without one. */
  show(box: PartBox | null, share: number): void {
    this.view.visible = box !== null && share > 0;
    this.view.alpha = share;
    if (!box || !this.view.visible) return;
    this.view.position.y = box.y;
    const { face, border } = canvasSurfaceColors();
    const key = `${box.width}|${box.height}|${face}|${border}|${squareCorners()}`;
    if (key === this.drawn) return;
    this.drawn = key;
    this.surface.clear();
    drawRaised(this.surface, { ...box, y: 0 }, { corner: PANEL.corner });
  }
}
