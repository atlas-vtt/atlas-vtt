import { Buffer, BufferUsage, Geometry, Matrix, Mesh, RenderTexture, Sprite, Texture, type Renderer, type Shader } from 'pixi.js';
import type { WeatherKind } from '../../lighting/sceneWeather';
import type { PixelRect } from '../mosaicCanvas/pyramid';
import { contextLost, maxTextureSide } from '../lighting/engine/gpu';
import type { WeatherUniforms } from './weatherShader';

/** Soft weather kinds fade detail below 6-8 screen pixels, so half-resolution caching stays indistinguishable. */
const CACHE_DIVISOR = 2;

export function isSoftWeather(kind: WeatherKind): boolean {
  return kind === 'mist' || kind === 'clouds';
}

export interface SoftWeatherViewport {
  readonly x: number;
  readonly y: number;
  readonly rotation: number;
  readonly scale: { readonly x: number; readonly y: number };
}

export interface SoftWeatherCacheHost {
  readonly renderer: Renderer;
  readonly viewport: SoftWeatherViewport;
  addBeforeRender(hook: () => void): () => void;
}

export interface SoftWeatherSource {
  readonly kind: WeatherKind;
  readonly shader: Shader;
  readonly uniforms: WeatherUniforms;
  readonly rect: PixelRect;
  readonly cell: number;
  readonly version: number;
}

/**
 * Caches band-limited soft weather (`mist`, `clouds`) in an offscreen half-resolution texture for
 * the canvas's current view, reusing it across frames where neither the weather's animation clock
 * nor the camera changed (such as token drags between 30 FPS weather ticks). Any render with a
 * different camera, target size or version (player window, scene thumbnails, `stillFor`) falls
 * back to the live mesh inside `onRender`.
 */
export class SoftWeatherCache {
  readonly sprite = new Sprite({ texture: Texture.EMPTY, label: 'weather-cache' });
  private readonly quadData = new Float32Array(8);
  private readonly quadBuffer = new Buffer({ data: this.quadData, usage: BufferUsage.VERTEX | BufferUsage.COPY_DST });
  private readonly quadGeometry = new Geometry({
    attributes: { aPosition: { buffer: this.quadBuffer, format: 'float32x2' } },
    indexBuffer: new Buffer({ data: new Uint32Array([0, 1, 2, 0, 2, 3]), usage: BufferUsage.INDEX }),
  });
  private readonly transform = new Matrix();
  private offscreen: Mesh<Geometry, Shader> | null = null;
  private target: RenderTexture | null = null;
  private valid = false;
  private version = -1;
  private kind: WeatherKind | null = null;
  private vx = 0;
  private vy = 0;
  private sx = 0;
  private sy = 0;
  private res = 0;
  private rootW = 0;
  private rootH = 0;
  private readonly stopBeforeRender: () => void;
  private readonly contextListener = { contextChange: (): void => this.invalidate() };

  constructor(private readonly host: SoftWeatherCacheHost, getSource: () => SoftWeatherSource | null) {
    this.sprite.eventMode = 'none';
    this.sprite.visible = false;
    this.stopBeforeRender = host.addBeforeRender(() => this.prepare(getSource()));
    host.renderer.runners.contextChange.add(this.contextListener);
  }

  /** Marks the cached picture out of date and hides the sprite until the next `prepare`. */
  invalidate(): void {
    this.valid = false;
    if (this.sprite.visible) this.sprite.visible = false;
  }

  /** Drops the cached texture when weather is cleared or switched to a non-soft kind. */
  release(): void {
    this.invalidate();
    this.detachOffscreen();
    this.releaseTarget();
  }

  /** Chooses between the cached sprite and the live mesh for the render about to run (`onRender`). */
  apply(renderer: Renderer, liveMesh: Mesh<Geometry, Shader>, source: SoftWeatherSource): void {
    const { viewport } = this.host;
    const root = renderer.renderTarget.rootRenderTarget;
    const useCache =
      this.valid
      // Not the player window or another texture, which may have as many pixels of a wider view.
      && root.colorTexture === renderer.view.texture.source
      && this.version === source.version
      && this.kind === source.kind
      && viewport.x === this.vx
      && viewport.y === this.vy
      && viewport.scale.x === this.sx
      && viewport.scale.y === this.sy
      && viewport.rotation === 0
      && renderer.resolution === this.res
      && root.pixelWidth === this.rootW
      && root.pixelHeight === this.rootH;
    if (this.sprite.visible !== useCache) this.sprite.visible = useCache;
    if (liveMesh.visible === useCache) liveMesh.visible = !useCache;
  }

  destroy(): void {
    this.stopBeforeRender();
    this.host.renderer.runners.contextChange.remove(this.contextListener);
    this.release();
    this.quadGeometry.destroy(true);
    this.sprite.removeFromParent();
    this.sprite.destroy();
  }

  private prepare(source: SoftWeatherSource | null): void {
    const { renderer, viewport } = this.host;
    if (!source || !isSoftWeather(source.kind) || contextLost(renderer)) {
      if (!source || !isSoftWeather(source.kind)) this.release();
      else this.invalidate();
      return;
    }
    const sx = viewport.scale.x;
    const sy = viewport.scale.y;
    const res = renderer.resolution;
    const rootSource = renderer.view.texture.source;
    const rootW = rootSource.pixelWidth;
    const rootH = rootSource.pixelHeight;
    const screenW = rootW / res;
    const screenH = rootH / res;
    if (!(sx > 0 && sy > 0 && res > 0 && rootW > 0 && rootH > 0) || viewport.rotation !== 0) {
      this.invalidate();
      return;
    }
    const vx = viewport.x;
    const vy = viewport.y;
    if (
      this.valid
      && this.version === source.version
      && this.kind === source.kind
      && this.vx === vx
      && this.vy === vy
      && this.sx === sx
      && this.sy === sy
      && this.res === res
      && this.rootW === rootW
      && this.rootH === rootH
    ) {
      return;
    }
    const minX = Math.max(source.rect.x, -vx / sx);
    const minY = Math.max(source.rect.y, -vy / sy);
    const maxX = Math.min(source.rect.x + source.rect.width, (screenW - vx) / sx);
    const maxY = Math.min(source.rect.y + source.rect.height, (screenH - vy) / sy);
    const worldW = maxX - minX;
    const worldH = maxY - minY;
    if (!(worldW > 0 && worldH > 0)) {
      this.invalidate();
      return;
    }
    const cacheW = Math.max(1, Math.ceil((worldW * sx * res) / CACHE_DIVISOR));
    const cacheH = Math.max(1, Math.ceil((worldH * sy * res) / CACHE_DIVISOR));
    const maxSide = maxTextureSide(renderer);
    if (!maxSide || cacheW > maxSide || cacheH > maxSide) {
      this.invalidate();
      return;
    }
    this.invalidate();
    const target = this.ensureTarget(cacheW, cacheH);
    const d = this.quadData;
    d[0] = minX; d[1] = minY;
    d[2] = maxX; d[3] = minY;
    d[4] = maxX; d[5] = maxY;
    d[6] = minX; d[7] = maxY;
    this.quadBuffer.update();
    const offscreen = this.ensureOffscreen(source.shader);
    const scaleX = cacheW / worldW;
    const scaleY = cacheH / worldH;
    this.transform.set(scaleX, 0, 0, scaleY, -minX * scaleX, -minY * scaleY);
    source.uniforms.uPxOverride = Math.hypot(1 / (sx * res * source.cell), 1 / (sy * res * source.cell)) * 0.7071;
    try {
      renderer.render({ container: offscreen, target, transform: this.transform, clear: true, clearColor: [0, 0, 0, 0] });
    } finally {
      source.uniforms.uPxOverride = 0;
    }
    this.sprite.position.set(minX, minY);
    this.sprite.scale.set(worldW / cacheW, worldH / cacheH);
    this.valid = true;
    this.version = source.version;
    this.kind = source.kind;
    this.vx = vx;
    this.vy = vy;
    this.sx = sx;
    this.sy = sy;
    this.res = res;
    this.rootW = rootW;
    this.rootH = rootH;
  }

  private ensureTarget(width: number, height: number): RenderTexture {
    if (this.target && this.target.source.pixelWidth === width && this.target.source.pixelHeight === height) return this.target;
    this.releaseTarget();
    this.target = RenderTexture.create({ width, height, resolution: 1, scaleMode: 'linear', antialias: false, autoGenerateMipmaps: false });
    this.sprite.texture = this.target;
    return this.target;
  }

  private releaseTarget(): void {
    if (!this.target) return;
    this.sprite.texture = Texture.EMPTY;
    this.target.destroy(true);
    this.target = null;
  }

  private ensureOffscreen(shader: Shader): Mesh<Geometry, Shader> {
    if (!this.offscreen) {
      this.offscreen = new Mesh({ geometry: this.quadGeometry, shader, label: 'weather-cache-draw' });
    } else if (this.offscreen.shader !== shader) {
      this.offscreen.shader = shader;
    }
    return this.offscreen;
  }

  private detachOffscreen(): void {
    if (!this.offscreen) return;
    this.offscreen.destroy();
    this.offscreen = null;
  }
}
