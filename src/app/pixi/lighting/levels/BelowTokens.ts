import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import type { TokenEntity } from '../../../types';
import type { TokenPerception } from '../../../vision/tokenPerception';
import { HIDDEN_TOKEN_ALPHA } from '../../playerSafeFrame';
import { getTokenRingOuterDiameter, tokenArtBox } from '../../token-renderer/tokenRingMetrics';
import { loadedTokenRingTexture, loadTokenRingTexture } from '../../token-renderer/tokenRingTexture';
import { computeTokenPixelSize, computeTokenStrokeWidth } from '../../token-renderer/tokenSizing';
import { destroyTree } from '../../utils/destroyTree';

/** The view's token art, shared by every token that shows it, on the map and below: each holds what it shows (`TextureCache`). */
export interface TokenArt {
  hold(imagePath: string): BelowArtHold;
  /** What other plugins draw on single tokens (`TokenOverlays`), where the view has any; `redraw` is called when it changed. */
  looks?(redraw: () => void): BelowLooks;
}

/** A plugin's look on the tokens below: its layers in a token's `group`, by its `art` and a ring `diameter` wide. */
export interface BelowLooks {
  draw(group: Container, token: TokenEntity, art: Container, diameter: number): void;
  hidesRing(token: TokenEntity): boolean;
  /** How much of the ring's diameter the token's framed art fills, or null for the disc inside Atlas' ring. */
  artShare(token: TokenEntity): number | null;
  destroy(): void;
}

/** A token's hold on its art (`ArtHold`): unseen, its moving art asks for no frames. */
interface BelowArtHold {
  readonly texture: Promise<Texture>;
  setSeen(seen: boolean): void;
  release(): void;
}

interface Shown {
  token: TokenEntity;
  group: Container;
  art: Sprite;
  mask: Graphics;
  ring: Sprite;
  /** The art this token holds, and the load that brings it. */
  path: string;
  hold: BelowArtHold | null;
  load: number;
}

/** How a token below shows in the picture being drawn: not at all, or at an opacity. */
export type BelowTokenLook = { visible: false } | { visible: true; alpha: number };

/** How the tokens below look in a picture: as the players perceive them (`perception`), or as the GM sees them, hidden ones translucent. */
export function tokenLook(perception: TokenPerception | null): (token: TokenEntity) => BelowTokenLook {
  return (token) => {
    if (!perception) return { visible: true, alpha: token.isHidden ? HIDDEN_TOKEN_ALPHA : 1 };
    return perception(token.id) === 'seen' ? { visible: true, alpha: 1 } : { visible: false };
  };
}

/**
 * The tokens of a level below the view, as its picture through the view's openings draws them:
 * their art in its circle with its ring (unframed art whole) and what other plugins draw on them (`BelowLooks`), at its size, turn and place in the order, and nothing else
 * (no name, bars or controls), never hit-tested. Which of them show is the picture's (`show`).
 */
export class BelowTokens {
  readonly view = new Container({ label: 'tokens-below', sortableChildren: true, eventMode: 'none', interactiveChildren: false });
  private readonly shown = new Map<string, Shown>();
  private tokens: Record<string, TokenEntity> | null = null;
  private cellSize = 0;
  private ringScale = 1;
  private loads = 0;
  private readonly looks: BelowLooks | null;

  constructor(private readonly art: TokenArt, private readonly onArt: () => void) {
    this.looks = art.looks?.(() => this.drawLooks()) ?? null;
  }

  /** A plugin changed what it draws on tokens, or a picture of it arrived: every token below wears it anew. */
  private drawLooks(): void {
    for (const shown of this.shown.values()) {
      this.fitArt(shown);
      this.drawRing(shown);
    }
    this.onArt();
  }

  /** Follows the level's tokens; the same record, cell size and ring size (`tokenSettings.tokenRingSize`) again do nothing. */
  sync(tokens: Record<string, TokenEntity>, cellSize: number, ringScale: number): void {
    if (tokens === this.tokens && cellSize === this.cellSize && ringScale === this.ringScale) return;
    const resized = cellSize !== this.cellSize || ringScale !== this.ringScale;
    this.tokens = tokens;
    this.cellSize = cellSize;
    this.ringScale = ringScale;
    for (const [id, shown] of this.shown) {
      if (!tokens[id]) this.remove(id, shown);
    }
    for (const token of Object.values(tokens)) {
      const existing = this.shown.get(token.id);
      // Immer hands out a new token whenever one changes: the others are left as they are.
      if (!existing) this.place(this.add(token), token);
      else if (existing.token !== token || resized) this.place(existing, token);
    }
  }

  /** How every token looks by `look`, as a key: the same key, the same tokens shown alike. */
  lookKey(look: (token: TokenEntity) => BelowTokenLook): string {
    let key = '';
    for (const { token } of this.shown.values()) {
      const decided = look(token);
      key += decided.visible ? `${decided.alpha},` : '-,';
    }
    return key;
  }

  /** Shows each token as `look` says, for the picture about to be drawn. */
  show(look: (token: TokenEntity) => BelowTokenLook): void {
    for (const { token, group } of this.shown.values()) {
      const decided = look(token);
      group.visible = decided.visible;
      if (decided.visible) group.alpha = decided.alpha;
    }
  }

  /** Lets go of every token and of the art each holds. */
  destroy(): void {
    this.looks?.destroy();
    for (const [id, shown] of this.shown) this.remove(id, shown);
    destroyTree(this.view);
  }

  private add(token: TokenEntity): Shown {
    const group = new Container({ label: 'token-below' });
    const art = new Sprite(Texture.EMPTY);
    art.anchor.set(0.5);
    const mask = new Graphics();
    art.mask = mask;
    const ring = new Sprite(Texture.EMPTY);
    ring.label = 'token-below-ring';
    ring.anchor.set(0.5);
    group.addChild(mask, art, ring);
    this.view.addChild(group);
    const shown: Shown = { token, group, art, mask, ring, path: '', hold: null, load: 0 };
    this.shown.set(token.id, shown);
    return shown;
  }

  private place(shown: Shown, token: TokenEntity): void {
    shown.token = token;
    shown.group.position.set(token.x, token.y);
    shown.group.zIndex = token.layer ?? 0;
    shown.art.rotation = ((token.rotation ?? 0) * Math.PI) / 180;
    shown.ring.rotation = shown.art.rotation;
    this.fitArt(shown);
    this.drawRing(shown);
    const path = token.imagePath ?? '';
    if (path !== shown.path || shown.load === 0) this.load(shown, path);
  }

  /** The art as the map draws it (`syncTokenArtwork`): in its circle when framed, whole and proportional to the ring's outer edge when not. */
  private fitArt(shown: Shown): void {
    const { art, mask, token } = shown;
    const framed = token.showRing !== false;
    const size = computeTokenPixelSize(this.cellSize, token.size || 1);
    const stroke = computeTokenStrokeWidth(this.cellSize);
    const ring = getTokenRingOuterDiameter(size * this.ringScale, stroke, this.ringScale);
    const share = framed ? this.looks?.artShare(token) ?? null : null;
    const disc = share === null ? size : ring * share;
    const box = tokenArtBox(disc, stroke, framed, art.texture.width, art.texture.height);
    art.width = box.width;
    art.height = box.height;
    mask.clear().circle(0, 0, disc / 2).fill({ color: 0xffffff });
    art.mask = framed ? mask : null;
    mask.visible = framed;
    this.looks?.draw(shown.group, token, art, ring);
  }

  /** The ring the map draws around the token (`SpriteFactory.createTokenRing`): its texture, tinted, white without a colour. */
  private drawRing(shown: Shown): void {
    const { ring, token } = shown;
    const texture = loadedTokenRingTexture();
    ring.visible = token.showRing !== false && texture !== null && this.looks?.hidesRing(token) !== true;
    if (token.showRing === false) return;
    if (!texture) {
      void loadTokenRingTexture().then((loaded) => {
        if (!loaded || ring.destroyed) return;
        this.drawRing(shown);
        this.onArt();
      });
      return;
    }
    const size = computeTokenPixelSize(this.cellSize, token.size || 1) * this.ringScale;
    ring.texture = texture;
    ring.width = ring.height = getTokenRingOuterDiameter(size, computeTokenStrokeWidth(this.cellSize), this.ringScale);
    const tint = Number.parseInt((token.ringColor || '#ffffff').replace('#', ''), 16);
    ring.tint = Number.isFinite(tint) ? tint : 0xffffff;
  }

  /** Takes the art of `path` for the token, letting go of what it held; a later load wins over an earlier one still on its way. */
  private load(shown: Shown, path: string): void {
    shown.hold?.release();
    shown.path = path;
    // A picture drawn now and then: it shows the frame a video is at and asks for none.
    shown.hold = this.art.hold(path);
    shown.hold.setSeen(false);
    const load = ++this.loads;
    shown.load = load;
    void shown.hold.texture.then((texture) => {
      if (shown.load !== load || shown.art.destroyed) return;
      shown.art.texture = texture;
      // The texture changed the art's size: the token's size again.
      this.fitArt(shown);
      this.onArt();
    }).catch((error: unknown) => {
      console.warn('[BelowTokens] A token\'s art could not be loaded:', error);
    });
  }

  private remove(id: string, shown: Shown): void {
    this.shown.delete(id);
    shown.hold?.release();
    shown.hold = null;
    shown.load = -1;
    shown.art.mask = null;
    destroyTree(shown.group);
  }
}
