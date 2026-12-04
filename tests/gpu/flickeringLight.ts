import type { Application } from 'pixi.js';
import { requestRender } from '../../src/app/pixi/RenderScheduler';
import { animationFrameDue, frameTime, slotsOf } from '../../src/app/pixi/utils/animationFrames';
import { FLICKER_INTERVAL_MS } from '../../src/app/lighting/lightingConstants';

/** A flickering light's renders: the display frames it asked for one at (`frameTime`), and what puts it out. */
export interface FlickeringLight {
  readonly askedAt: ReadonlySet<number>;
  stop(): void;
}

/**
 * A light of `app`'s scene that flickers as the lighting's lights do at high quality
 * (`LightingWorld.flickerDue`): a render on every frame of the map's animation clock at the
 * flicker's interval, whatever else the scene shows.
 */
export function flickeringLight(app: Application): FlickeringLight {
  const askedAt = new Set<number>();
  let last: number | null = null;
  const flicker = (): void => {
    const now = frameTime(app.ticker);
    if (!animationFrameDue(now, last, slotsOf(FLICKER_INTERVAL_MS))) return;
    last = now;
    askedAt.add(now);
    requestRender(app);
  };
  app.ticker.add(flicker);
  return { askedAt, stop: () => app.ticker.remove(flicker) };
}
