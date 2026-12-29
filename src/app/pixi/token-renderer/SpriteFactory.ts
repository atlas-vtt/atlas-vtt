/**
 * Token Sprite Factory
 * 
 * Handles creation and management of token sprites and containers.
 */

import { Container, Graphics, Sprite, Circle, Texture, CanvasSource } from 'pixi.js';
import { drawTokenRing, onTokenLookRedrawn, playTokenLook, releaseTokenLook, syncTokenArtwork, turnTokenLook } from './tokenArtwork';
import type { TokenGroupContainer } from './types';
import type { ArtHold } from './art/artHold';
import type { MovingPictures } from './look/movingPictures';
import type { TokenEntity } from '../../types';
import type { GridSystem } from '../../grid/GridSystem';
import { destroyTree } from '../utils/destroyTree';
import { textureCanvas } from '../utils/textureCanvas';
import { onDefaultRingChange } from '../../tokenLooks/lookSource';
import { loadedTokenRingTexture, loadTokenRingTexture } from './tokenRingTexture';
import { OVERLAYS_LABEL } from './TokenOverlays';
import { computeTokenPixelSize, computeTokenStrokeWidth } from './tokenSizing';

// Cached textures - generated once, reused for all tokens
let cachedGlassTexture: Texture | null = null;

export class SpriteFactory {
  private gridSystem: GridSystem;
  public isPlayerView: boolean;
  private onTokenRingTextureReady: (() => void) | undefined;
  private stopFollowingDefaultRing: (() => void) | undefined;
  private ringTextureLoad: Promise<Texture | null> | null = null;
  /** Hears a token's look drawn again by itself, once a picture of it arrived: its place in the view may have grown. */
  onLookRedrawn: ((group: TokenGroupContainer) => void) | undefined;
  /** Plays the moving rings and effects of the tokens made from now on; without it they show their stills. */
  movingPictures: MovingPictures | undefined;

  constructor(gridSystem: GridSystem, isPlayerView: boolean = false) {
    this.gridSystem = gridSystem;
    this.isPlayerView = isPlayerView;
  }

  /** The token's group, showing `texture`, the art `artHold` holds, which the group holds from here on. */
  async createTokenSprite(token: TokenEntity, texture: Texture, artHold: ArtHold): Promise<TokenGroupContainer> {
    const { tokenSize, strokeWidth } = this.calculateTokenSize(token);

    const tokenGroup: TokenGroupContainer = Object.assign(new Container(), {
      tokenId: token.id,
      tokenData: token,
      tokenSize,
      artPath: token.imagePath ?? '',
      artHold,
      strokeWidth,
    });
    tokenGroup.label = 'tokenGroup';
    tokenGroup.sortableChildren = true;
    tokenGroup.zIndex = token.layer || 0;
    tokenGroup.position.set(token.x, token.y);
    tokenGroup.eventMode = 'passive';
    // Children stay hit-testable so resize/rotate handles parented to the group receive pointer events
    tokenGroup.interactiveChildren = true;

    // Holds the art, its turn and its size on the footprint; the look draws what shows
    const sprite = new Sprite(texture);
    sprite.anchor.set(0.5);
    sprite.width = tokenSize;
    sprite.height = tokenSize;
    sprite.zIndex = 0;
    sprite.label = 'tokenSprite';
    sprite.eventMode = 'none';
    sprite.interactive = false;

    // Create invisible background for bounds/z-ordering without submitting an empty draw call per token
    const maskRadius = tokenSize / 2;
    const tokenBackground = new Graphics();
    tokenBackground.circle(0, 0, maskRadius);
    tokenBackground.fill({ color: 0x000000, alpha: 0 });
    tokenBackground.eventMode = 'none';
    tokenBackground.interactive = false;
    tokenBackground.renderable = false;
    tokenBackground.zIndex = -10;
    tokenBackground.label = 'tokenBackground';

    // Apply rotation to sprite if specified
    if (token.rotation) {
      sprite.rotation = (token.rotation * Math.PI) / 180;
    }

    // Add children to container
    tokenGroup.addChild(tokenBackground);
    tokenGroup.addChild(sprite);

    // Add glass dome overlay for polished look
    this.createGlassOverlay(tokenGroup, tokenSize);

    onTokenLookRedrawn(tokenGroup, () => this.onLookRedrawn?.(tokenGroup));
    if (this.movingPictures) playTokenLook(tokenGroup, this.movingPictures);
    this.createTokenRing(tokenGroup, token.ringColor || '#ffffff');

    return tokenGroup;
  }

  updateTokenSize(tokenId: string, container: TokenGroupContainer, size: number): void {
    const { tokenSize, strokeWidth } = this.calculateTokenSizeFromMultiplier(size);
    
    // Update sprite size
    const sprite = container.getChildByLabel('tokenSprite') as Sprite;
    if (sprite) {
      sprite.width = tokenSize;
      sprite.height = tokenSize;
    }

    const maskRadius = tokenSize / 2;

    // Update hit area
    if (sprite) {
      sprite.hitArea = new Circle(0, 0, maskRadius);
    }

    // Update background
    const tokenBackground = container.getChildByLabel('tokenBackground') as Graphics;
    if (tokenBackground) {
      tokenBackground.clear();
      tokenBackground.circle(0, 0, maskRadius);
      tokenBackground.fill({ color: 0x000000, alpha: 0 });
      tokenBackground.hitArea = new Circle(0, 0, maskRadius);
    }

    // Store updated size metadata
    container.tokenSize = tokenSize;
    container.strokeWidth = strokeWidth;
    syncTokenArtwork(container, tokenSize);
  }

  /** Turns the token's look and the overlays other plugins draw on it, never the container: its UI and glass stay upright. */
  updateTokenRotation(container: Container, rotation: number): void {
    const radians = (rotation * Math.PI) / 180;
    for (const label of ['tokenSprite', OVERLAYS_LABEL]) {
      const part = container.getChildByLabel(label);
      if (part) part.rotation = radians;
    }
    turnTokenLook(container, radians);
  }

  /** Calls `callback` once the rings' texture is there, and again whenever the default ring turned into another; undefined stops it. */
  setTokenRingTextureReadyCallback(callback: (() => void) | undefined): void {
    this.onTokenRingTextureReady = callback;
    this.stopFollowingDefaultRing?.();
    this.stopFollowingDefaultRing = callback && onDefaultRingChange(() => {
      void loadTokenRingTexture().then(() => this.onTokenRingTextureReady?.());
    });

    if (callback && loadedTokenRingTexture()) {
      callback();
    }
  }

  preloadTokenRingTexture(): Promise<Texture | null> {
    const loaded = loadedTokenRingTexture();
    if (loaded) return Promise.resolve(loaded);

    // One pending load per factory, so tokens created meanwhile announce the texture once.
    this.ringTextureLoad ??= loadTokenRingTexture().then((texture) => {
      this.ringTextureLoad = null;
      if (texture) this.onTokenRingTextureReady?.();
      return texture;
    });
    return this.ringTextureLoad;
  }

  /**
   * Draws the token's look again, its ring `tokenSizeOverride` (the scene's ring size) across where given and in
   * `ringColor` over the look's own colour (white: the look's); returns the ring as drawn, null where it wears none.
   */
  createTokenRing(container: TokenGroupContainer, ringColor: string | null, tokenSizeOverride?: number): Container | null {
    const tokenSize = container.tokenSize || 70;
    const scaled = typeof tokenSizeOverride === 'number' && Number.isFinite(tokenSizeOverride) && tokenSizeOverride > 0 ? tokenSizeOverride : tokenSize;
    container.strokeWidth ||= computeTokenStrokeWidth(this.gridSystem.getOptions().size);
    return drawTokenRing(container, tokenSize, scaled / tokenSize, ringColor);
  }

  /**
   * Creates and caches a high-quality glass dome texture.
   */
  private getGlassTexture(): Texture {
    if (cachedGlassTexture) {
      return cachedGlassTexture;
    }

    const size = 512;
    const drawn = textureCanvas(size, size);
    if (!drawn) return Texture.EMPTY;
    const { canvas, context: ctx } = drawn;

    const centerX = size / 2;
    const centerY = size / 2;
    const radius = size / 2;

    ctx.clearRect(0, 0, size, size);

    // Create clipping circle
    ctx.beginPath();
    ctx.arc(centerX, centerY, radius, 0, Math.PI * 2);
    ctx.clip();

    // Layer 1: Edge vignette
    const vignetteGradient = ctx.createRadialGradient(
      centerX, centerY, radius * 0.3,
      centerX, centerY, radius
    );
    vignetteGradient.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vignetteGradient.addColorStop(0.55, 'rgba(0, 0, 0, 0)');
    vignetteGradient.addColorStop(0.65, 'rgba(0, 0, 0, 0.03)');
    vignetteGradient.addColorStop(0.75, 'rgba(0, 0, 0, 0.08)');
    vignetteGradient.addColorStop(0.82, 'rgba(0, 0, 0, 0.15)');
    vignetteGradient.addColorStop(0.88, 'rgba(0, 0, 0, 0.25)');
    vignetteGradient.addColorStop(0.93, 'rgba(0, 0, 0, 0.35)');
    vignetteGradient.addColorStop(0.97, 'rgba(0, 0, 0, 0.45)');
    vignetteGradient.addColorStop(1, 'rgba(0, 0, 0, 0.55)');

    ctx.fillStyle = vignetteGradient;
    ctx.fillRect(0, 0, size, size);

    // Layer 2: Main specular highlight
    ctx.save();
    const highlightGradient = ctx.createRadialGradient(
      centerX, centerY - radius * 0.15, radius * 0.1,
      centerX, centerY - radius * 0.15, radius * 0.85
    );
    highlightGradient.addColorStop(0, 'rgba(255, 255, 255, 0.2)');
    highlightGradient.addColorStop(0.3, 'rgba(255, 255, 255, 0.06)');
    highlightGradient.addColorStop(0.5, 'rgba(255, 255, 255, 0.02)');
    highlightGradient.addColorStop(1, 'rgba(255, 255, 255, 0)');

    ctx.fillStyle = highlightGradient;
    ctx.beginPath();
    ctx.arc(centerX, centerY, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Layer 3: Soft diffused specular glow (no hard core)
    const dotX = centerX - radius * 0.32;
    const dotY = centerY - radius * 0.35;
    const dotGlow = ctx.createRadialGradient(
      dotX, dotY, 0,
      dotX, dotY, radius * 0.4
    );
    dotGlow.addColorStop(0, 'rgba(255, 255, 255, 0.18)');
    dotGlow.addColorStop(0.4, 'rgba(255, 255, 255, 0.06)');
    dotGlow.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = dotGlow;
    ctx.beginPath();
    ctx.arc(dotX, dotY, radius * 0.4, 0, Math.PI * 2);
    ctx.fill();

    // Layer 4: Smaller secondary diffused glow
    const dot2X = centerX - radius * 0.18;
    const dot2Y = centerY - radius * 0.5;
    const dot2Glow = ctx.createRadialGradient(
      dot2X, dot2Y, 0,
      dot2X, dot2Y, radius * 0.22
    );
    dot2Glow.addColorStop(0, 'rgba(255, 255, 255, 0.14)');
    dot2Glow.addColorStop(0.5, 'rgba(255, 255, 255, 0.04)');
    dot2Glow.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = dot2Glow;
    ctx.beginPath();
    ctx.arc(dot2X, dot2Y, radius * 0.22, 0, Math.PI * 2);
    ctx.fill();

    // Layer 5: Rim light at bottom
    ctx.beginPath();
    ctx.arc(centerX, centerY, radius - 2, Math.PI * 0.15, Math.PI * 0.85);
    const rimGradient = ctx.createLinearGradient(
      centerX - radius, centerY + radius * 0.7,
      centerX + radius, centerY + radius * 0.7
    );
    rimGradient.addColorStop(0, 'rgba(255, 255, 255, 0)');
    rimGradient.addColorStop(0.3, 'rgba(255, 255, 255, 0.1)');
    rimGradient.addColorStop(0.5, 'rgba(255, 255, 255, 0.15)');
    rimGradient.addColorStop(0.7, 'rgba(255, 255, 255, 0.1)');
    rimGradient.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.strokeStyle = rimGradient;
    ctx.lineWidth = 3;
    ctx.stroke();

    const glassSource = new CanvasSource({ resource: canvas, autoGenerateMipmaps: true, scaleMode: 'linear' });
    cachedGlassTexture = new Texture({ source: glassSource });
    return cachedGlassTexture;
  }

  createGlassOverlay(container: Container, tokenSize: number): Sprite {
    // Use cached glass texture or create it once
    const glassTexture = this.getGlassTexture();
    
    const glassOverlay = new Sprite(glassTexture);
    glassOverlay.label = 'glassOverlay';
    glassOverlay.anchor.set(0.5);
    glassOverlay.width = tokenSize;
    glassOverlay.height = tokenSize;
    glassOverlay.zIndex = 1;
    glassOverlay.eventMode = 'none';
    glassOverlay.interactive = false;
    
    container.addChild(glassOverlay);
    
    return glassOverlay;
  }

  destroyTokenSprite(container: Container): void {
    // The look, its ring and badges are all children of the group
    releaseTokenLook(container);
    destroyTree(container);
  }

  // Private helper methods

  private calculateTokenSize(token: TokenEntity): { tokenSize: number; strokeWidth: number } {
    return this.calculateTokenSizeFromMultiplier(token.size || 1);
  }

  private calculateTokenSizeFromMultiplier(sizeMultiplier: number): { tokenSize: number; strokeWidth: number } {
    const gridSize = this.gridSystem.getOptions().size;
    return {
      tokenSize: computeTokenPixelSize(gridSize, sizeMultiplier),
      strokeWidth: computeTokenStrokeWidth(gridSize),
    };
  }
}
