import type { Application } from 'pixi.js';
import type { Viewport } from 'pixi-viewport';
import { DEFAULT_LIGHTING_QUALITY, type LightingQualitySource } from '../../lighting/lightingQuality';
import { viewPlayback, type PlayersView } from '../liquids/viewLiquids';
import { addBeforeRender, BEFORE_RENDER_ORDER } from '../RenderScheduler';
import { WeatherLayer, type WeatherLayerDeps } from './WeatherLayer';

/**
 * The weather of a view's scene, played as the liquids are (`viewPlayback`) at the quality's
 * frames a second, at every zoom: its particles keep their size on screen, so zoomed far out it
 * moves as it does close by.
 */
export function createViewWeather(app: Application, viewport: Viewport, store: WeatherLayerDeps['store'], quality?: LightingQualitySource, players: () => PlayersView | null = () => null): WeatherLayer {
  const { ticker, requestRender, inView, drawable, detail } = viewPlayback(app, viewport, store, quality, players);
  const fps = (): number => (quality?.current() ?? DEFAULT_LIGHTING_QUALITY).liquidFps;
  const cache = drawable
    ? { renderer: app.renderer, viewport, addBeforeRender: (hook: () => void): (() => void) => addBeforeRender(app, hook, BEFORE_RENDER_ORDER.weather) }
    : undefined;
  return new WeatherLayer({ store, ticker, requestRender, inView, drawable, detail, fps, ...(cache ? { cache } : {}) });
}
