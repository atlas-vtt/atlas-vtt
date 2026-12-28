import { Container } from 'pixi.js';
import { MapButton } from '../MapButton';
import { canvasBadgeColors } from '../utils/canvasBadgeColors';
import { destroyTree } from '../utils/destroyTree';

/**
 * The disc of a turn handle with the map's rotate glyph, in screen pixels: whoever owns it places
 * it and scales it back to the world.
 */
export class TurnGrip {
  readonly view = new Container({ label: 'annotation-turn-handle', visible: false });
  private readonly button: MapButton;
  private drawn = '';

  constructor(radius: number) {
    this.button = new MapButton('rotate', radius, { hairline: 1 });
    this.view.addChild(this.button);
  }

  /** Shows the disc, stronger while `emphasised` (hovered or held), in the theme as it is now. */
  show(emphasised: boolean): void {
    this.view.visible = true;
    const { background, stroke } = canvasBadgeColors();
    const key = `${emphasised}|${background}|${stroke}`;
    if (key === this.drawn) return;
    this.drawn = key;
    this.button.setEmphasised(emphasised);
    this.button.paint();
  }

  hide(): void {
    this.view.visible = false;
  }

  destroy(): void {
    destroyTree(this.view);
  }
}
