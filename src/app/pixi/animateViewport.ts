import { Animate, type IAnimateOptions, type Viewport } from 'pixi-viewport';

/** A Penner easing as pixi-viewport calls it: time, start, change, duration. */
type Easing = (time: number, start: number, change: number, duration: number) => number;

/**
 * pixi-viewport's glide turns its target zoom into a world width by the screen it starts on, so a pane that changes
 * size on the way (a note's split folded into the map, a sidebar sliding open) would end it at another zoom, up to the
 * zoom limit. This one carries the rest of the glide over to the new screen: from the zoom shown, in the time left,
 * to the zoom asked for.
 */
class ResizeSafeAnimate extends Animate {
  override resize(): void {
    const { scale, time } = this.options;
    if (scale === undefined || this.width === null) return;
    const ease = this.options.ease as Easing;
    const done = Math.min(1, ease(this.time, 0, 1, time));
    const target = this.parent.screenWidth / scale;
    const shown = this.parent.screenWidthInWorldPixels;
    this.width = target;
    this.deltaWidth = done < 1 ? (target - shown) / (1 - done) : 0;
    this.startWidth = target - this.deltaWidth;
  }
}

/** Glides the camera as `viewport.animate` does, to a zoom that holds when the view changes size on the way. */
export function animateViewport(viewport: Viewport, options: IAnimateOptions): void {
  viewport.plugins.add('animate', new ResizeSafeAnimate(viewport, options));
}
