import { DEPTH_PART_LABEL } from '../../src/app/pixi/token-renderer/look/depth/depthPart';
import { CanvasSource, Container, Rectangle, RenderTexture, Texture, WebGLRenderer } from 'pixi.js';
import { expect, vi } from 'vitest';
import type { GridSystem } from '../../src/app/grid/GridSystem';
import { SpriteFactory } from '../../src/app/pixi/token-renderer/SpriteFactory';
import type { TokenGroupContainer } from '../../src/app/pixi/token-renderer/types';
import type { ShownLook } from '../../src/app/tokenLooks/shownLook';
import type { TokenEntity } from '../../src/app/types';
import { installTestLooks, ownRing, picture, PLAIN_LOOK, type TestLooks } from './lookFixtures';

export type Rgb = readonly [number, number, number];
/** The colour `dx`, `dy` points from the token's centre. */
export type Pixels = (dx: number, dy: number) => Rgb;

export const isGreen = ([r, g, b]: Rgb): boolean => g > 120 && g > r + 60 && g > b + 60;
export const isRed = ([r, g, b]: Rgb): boolean => r > 120 && r > g + 60 && r > b + 60;
export const isBlue = ([r, g, b]: Rgb): boolean => b > 90 && b > r + 40 && b > g + 40;

/** A round red ring, its inner edge at 0.7 of its half width, `alpha` opaque, with what `more` adds. */
export const redRing = (alpha = 1, more?: (context: CanvasRenderingContext2D) => void): string => picture(256, 256, (context) => {
  context.strokeStyle = `rgba(255, 0, 0, ${alpha})`;
  context.lineWidth = 38;
  context.beginPath();
  context.arc(128, 128, 109, 0, Math.PI * 2);
  context.stroke();
  more?.(context);
});

/** A green bar across the art's middle, from edge to edge, clear above and below. */
const paintBar = (context: CanvasRenderingContext2D): void => {
  context.fillStyle = '#00ff00';
  context.fillRect(0, 104, 256, 48);
};

function ownArt(): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  paintBar(canvas.getContext('2d')!);
  return new Texture({ source: new CanvasSource({ resource: canvas, autoGenerateMipmaps: true }) });
}

/** The green bar in a red ring over blue, coming over the ring on the right. */
export const depthLook = (changes: Partial<ShownLook> = {}): ShownLook => ({
  ...PLAIN_LOOK,
  ring: ownRing('ring.png', { opening: { x: 0, y: 0, radius: 0.7 } }),
  background: { kind: 'colour', colour: '#0000ff' },
  art: { picture: { kind: 'vault', path: 'bar.png' }, scale: 1.2, x: 0, y: 0 },
  over: { kind: 'arc', arc: { at: 90, width: 90 } },
  depth: true,
  ...changes,
});

/** Tokens drawn through `SpriteFactory` in a view that pans as Atlas's does: a render group around the tokens' own. */
export class DepthView {
  readonly renderer = new WebGLRenderer();
  readonly factory = new SpriteFactory({ getOptions: () => ({ size: 200, type: 'square' }) } as unknown as GridSystem);
  readonly stage = new Container();
  readonly tokens = new Container({ isRenderGroup: true });
  private readonly viewport = new Container();
  private readonly groups: TokenGroupContainer[] = [];
  looks!: TestLooks;

  async init(): Promise<void> {
    await this.renderer.init({ width: 800, height: 800, antialias: false, backgroundAlpha: 1 });
    this.stage.addChild(this.viewport);
    this.viewport.enableRenderGroup();
    this.viewport.addChild(this.tokens);
    await this.factory.preloadTokenRingTexture();
  }

  start(): void {
    this.looks = installTestLooks();
    this.looks.files.set('ring.png', redRing());
    this.looks.files.set('bar.png', picture(256, 256, paintBar));
  }

  /** Lets go of every token. */
  empty(): void {
    for (const group of this.groups.splice(0)) this.factory.destroyTokenSprite(group);
  }

  end(): void {
    this.empty();
    this.looks.restore();
  }

  /** A token of `shown`, once `ready` holds of what is drawn of it: until its own pictures have loaded it wears others. */
  async token(id: string, shown: ShownLook, ready: (pixel: Pixels) => boolean, size = 1): Promise<TokenGroupContainer> {
    this.looks.set(id, shown);
    const group = await this.factory.createTokenSprite({ kind: 'token', id, imagePath: `${id}.png`, x: 0, y: 0, size } as TokenEntity, ownArt());
    this.tokens.addChild(group);
    this.groups.push(group);
    await vi.waitFor(() => expect(ready(this.at(400, 400))).toBe(true), { timeout: 5000, interval: 20 });
    return group;
  }

  /** The same once it is drawn with depth: until the form of its ring is read it stands there flat. */
  async deepToken(...of: Parameters<DepthView['token']>): Promise<TokenGroupContainer> {
    const group = await this.token(...of);
    await vi.waitFor(() => expect(group.getChildByLabel(DEPTH_PART_LABEL, true)).not.toBeNull(), { timeout: 5000, interval: 20 });
    return group;
  }

  /** A picture `width` × `height` of the view, `resolution` pixels a point, with the tokens' middle at (`x`, `y`) of it. */
  at(x: number, y: number, { width = 800, height = 800, resolution = 1 } = {}): Pixels {
    this.viewport.position.set(x, y);
    const target = RenderTexture.create({ width, height, resolution });
    this.renderer.render({ container: this.stage, target, clear: true, clearColor: [1, 1, 1, 1] });
    const { pixels, width: across } = this.renderer.extract.pixels({ target, resolution });
    target.destroy(true);
    return (dx, dy) => {
      const o = (Math.round((y + dy) * resolution) * across + Math.round((x + dx) * resolution)) * 4;
      return [pixels[o]!, pixels[o + 1]!, pixels[o + 2]!];
    };
  }

  /** A thumbnail of the 800 points around the tokens' middle, as a scene's is made, while the view stands at (`x`, `y`). */
  thumbnail(x: number, y: number): Texture {
    this.viewport.position.set(x, y);
    return this.renderer.generateTexture({ target: this.viewport, frame: new Rectangle(-400, -400, 800, 800), resolution: 1 });
  }
}
