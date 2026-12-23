import { Container, Texture } from 'pixi.js';
import type { TokenEntity } from '../../../types';
import type { TokenPerception } from '../../../vision/tokenPerception';
import { HIDDEN_TOKEN_ALPHA } from '../../playerSafeFrame';
import { TokenLookDrawing } from '../../token-renderer/look/TokenLookDrawing';
import { lookSource } from '../../../tokenLooks/lookSource';
import { computeTokenPixelSize, computeTokenStrokeWidth } from '../../token-renderer/tokenSizing';
import { destroyTree } from '../../utils/destroyTree';

/** The view's token art, shared by every token that shows it, on the map and below: each holds what it shows (`TextureCache`). */
export interface TokenArt {
  hold(imagePath: string): BelowArtHold;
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
  drawing: TokenLookDrawing;
  /** The token's own art, once it has loaded. */
  art: Texture;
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
 * their look as the map draws it (`TokenLookDrawing`), at its size, turn and place in the order, and nothing else
 * (no name, bars, controls or glass), never hit-tested. Which of them show is the picture's (`show`).
 */
export class BelowTokens {
  readonly view = new Container({ label: 'tokens-below', sortableChildren: true, eventMode: 'none', interactiveChildren: false });
  private readonly shown = new Map<string, Shown>();
  private tokens: Record<string, TokenEntity> | null = null;
  private cellSize = 0;
  private ringScale = 1;
  private loads = 0;
  private readonly stopFollowingLooks = lookSource.onChange((change) => {
    let redrawn = false;
    for (const shown of this.shown.values()) {
      if (!change.touches(shown.token)) continue;
      this.draw(shown);
      redrawn = true;
    }
    if (redrawn) this.onArt();
  });

  constructor(private readonly art: TokenArt, private readonly onArt: () => void) {}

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
    this.stopFollowingLooks();
    for (const [id, shown] of this.shown) this.remove(id, shown);
    destroyTree(this.view);
  }

  private add(token: TokenEntity): Shown {
    const group = new Container({ label: 'token-below' });
    const drawing = new TokenLookDrawing(() => this.onArt());
    group.addChild(drawing.behind, drawing.front);
    this.view.addChild(group);
    const shown: Shown = { token, group, drawing, art: Texture.EMPTY, path: '', hold: null, load: 0 };
    this.shown.set(token.id, shown);
    return shown;
  }

  private place(shown: Shown, token: TokenEntity): void {
    shown.token = token;
    shown.group.position.set(token.x, token.y);
    shown.group.zIndex = token.layer ?? 0;
    this.draw(shown);
    const path = token.imagePath ?? '';
    if (path !== shown.path || shown.load === 0) this.load(shown, path);
  }

  /** The look as the map draws it (`syncTokenArtwork`), without the glass. */
  private draw(shown: Shown): void {
    const { token } = shown;
    const look = lookSource.shownLook(token);
    shown.drawing.draw({
      look,
      diameter: computeTokenPixelSize(this.cellSize, token.size || 1),
      inset: computeTokenStrokeWidth(this.cellSize),
      ringScale: this.ringScale,
      colour: look.colour,
      art: shown.art,
      rotation: ((token.rotation ?? 0) * Math.PI) / 180,
    });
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
      if (shown.load !== load || shown.group.destroyed) return;
      shown.art = texture;
      this.draw(shown);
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
    shown.drawing.destroy();
    destroyTree(shown.group);
  }
}
