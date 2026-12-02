import type { Application } from 'pixi.js';
import type { Viewport } from 'pixi-viewport';
import { DEFAULT_LIGHTING_QUALITY, type LightingQualitySource } from '../../lighting/lightingQuality';
import { viewPlayback, type PlayersView } from '../liquids/viewLiquids';
import type { ViewAtlasStore } from '../../storeFactory';
import { WeatherLayer } from './WeatherLayer';

/**
 * The weather of a view's scene, played as the liquids are (`viewPlayback`) at the quality's
 * frames a second, at every zoom: its particles keep their size on screen, so zoomed far out it
 * moves as it does close by.
 */
export function createViewWeather(app: Application, viewport: Viewport, store: ViewAtlasStore, quality?: LightingQualitySource, players: () => PlayersView | null = () => null): WeatherLayer {
  const { ticker, requestRender, inView, drawable, detail } = viewPlayback(app, viewport, store, quality, players);
  const fps = (): number => (quality?.current() ?? DEFAULT_LIGHTING_QUALITY).liquidFps;
  return new WeatherLayer({ store, ticker, requestRender, inView, drawable, detail, fps });
}
