import { Container, Texture } from 'pixi.js';
import type { TokenEntity } from '../../../types';
import type { TokenPerception } from '../../../vision/tokenPerception';
import { HIDDEN_TOKEN_ALPHA } from '../../playerSafeFrame';
import type { MovingPictures } from '../../token-renderer/look/movingPictures';
import { TokenLookDrawing } from '../../token-renderer/look/TokenLookDrawing';
import { warmSceneDepth } from '../../token-renderer/look/depth/sceneLights';
import { lookSource } from '../../../tokenLooks/lookSource';
import { computeTokenPixelSize, computeTokenStrokeWidth } from '../../token-renderer/tokenSizing';
import { destroyTree } from '../../utils/destroyTree';

/** The view's token art, shared by every token that shows it, on the map and below: each holds what it shows (`TextureCache`). */
export interface TokenArt {
  hold(imagePath: string): BelowArtHold;
  /** Plays the moving rings and effects of looks; without it their stills show. */
  readonly movingPictures?: MovingPictures;
}

/** A token's hold on its art (`ArtHold`): unseen, its moving art asks for no frames. */
interface BelowArtHold {
  readonly texture: Promise<Texture>;
  setSeen(seen: boolean): void;
  onReplaced(listener: ((texture: Texture) => void) | null): void;
  release(): void;
}

interface Shown {
  token: TokenEntity;
  /** The token whose look is drawn: an earlier one while the next one's art is on its way, since a look changes with its art. */
  worn: TokenEntity;
  group: Container;
  drawing: TokenLookDrawing;
  /** The token's own art as drawn, and the hold that keeps it from being destroyed while it is. */
  art: Texture;
  hold: BelowArtHold | null;
  /** The art asked for last, and its hold until that art is drawn. */
  path: string;
  next: BelowArtHold | null;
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
  private readonly stopFollowingLooks = lookSource.onChange((change) => {
    let redrawn = false;
    for (const shown of this.shown.values()) {
      if (!change.touches(shown.worn)) continue;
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
    warmSceneDepth(this.view, Object.values(tokens));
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
    // As the token's art below: the frame its ring is at, asking for none.
    if (this.art.movingPictures) drawing.motion.play(this.art.movingPictures);
    drawing.motion.setSeen(false);
    group.addChild(drawing.behind, drawing.front);
    this.view.addChild(group);
    const shown: Shown = { token, worn: token, group, drawing, art: Texture.EMPTY, hold: null, path: '', next: null };
    this.shown.set(token.id, shown);
    return shown;
  }

  private place(shown: Shown, token: TokenEntity): void {
    shown.token = token;
    shown.group.position.set(token.x, token.y);
    shown.group.zIndex = token.layer ?? 0;
    const path = token.imagePath ?? '';
    if (path !== shown.path || (!shown.hold && !shown.next)) this.load(shown, path);
    // Art that is here comes a moment later all the same, and a picture may be drawn before that
    if (!shown.hold || !shown.next) shown.worn = token;
    this.draw(shown);
  }

  /** The look as the map draws it (`syncTokenArtwork`), without the glass. */
  private draw(shown: Shown): void {
    const { token, worn } = shown;
    const look = lookSource.shownLook(worn);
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

  /** Asks for the art of `path`, keeping the art drawn until it is there; a later load wins over an earlier one still on its way. */
  private load(shown: Shown, path: string): void {
    shown.next?.release();
    shown.path = path;
    // A picture drawn now and then: it shows the frame a video is at and asks for none.
    const next = this.art.hold(path);
    next.setSeen(false);
    shown.next = next;
    void next.texture.then((texture) => {
      if (shown.next !== next) return;
      shown.next = null;
      this.showArt(shown, next, texture);
    }).catch((error: unknown) => {
      console.warn('[BelowTokens] A token\'s art could not be loaded:', error);
    });
  }

  /** Draws `texture`, which `hold` keeps, and only then lets go of the art drawn before. */
  private showArt(shown: Shown, hold: BelowArtHold, texture: Texture): void {
    const previous = shown.hold;
    shown.hold = hold;
    shown.art = texture;
    shown.worn = shown.token;
    hold.onReplaced((replaced) => {
      shown.art = replaced;
      this.draw(shown);
      this.onArt();
    });
    this.draw(shown);
    this.onArt();
    previous?.release();
  }

  private remove(id: string, shown: Shown): void {
    this.shown.delete(id);
    shown.drawing.destroy();
    destroyTree(shown.group);
    for (const hold of [shown.hold, shown.next]) hold?.release();
    shown.hold = shown.next = null;
  }
}
