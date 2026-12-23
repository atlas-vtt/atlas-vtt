import type { AreaToken } from '../../measure/measureTokens';
import type { TokenRingPart } from '../measurePartsVisibility';
import { computeTokenPixelSize } from '../token-renderer/tokenSizing';
import { MeasureInk, type MeasureInkLayer } from '../utils/measureInk';

const ORIGIN = { x: 0, y: 0 };

/** Screen pixels between a token's rim and the ring around it. */
const RING_GAP = 3;

/** A token an area marks: where it stands and how far its rim lies from its centre, world pixels. */
export interface MarkedToken {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly radius: number;
}

/** The tokens `ids` of `tokens` as an area marks them: each with the circle its ring is drawn around, its art or its ring where that is wider (`ringScale`). */
export function markedTokens(ids: readonly string[], tokens: Readonly<Record<string, AreaToken>>, gridSize: number, ringScale: number): MarkedToken[] {
  return ids.flatMap((id) => {
    const token = tokens[id];
    if (!token) return [];
    return [{ id, x: token.x, y: token.y, radius: (computeTokenPixelSize(gridSize, token.size || 1) / 2) * Math.max(1, ringScale) }];
  });
}

/**
 * The rings on the tokens in one area: around each token, a little off its rim, in the area's
 * colour and in the ink measurements are drawn with, so it keeps its width on screen. Each ring is
 * a part of its own, since the players' picture rings only the tokens the players see
 * (`MeasurePartsVisibility`). A token that stays ringed keeps its ring.
 */
export class AreaTokenRings {
  private readonly inks = new Map<string, MeasureInk>();
  private parts: TokenRingPart[] = [];
  /** How far its measurement is on the map: a ring stays on its token and only fades. */
  private alpha = 1;
  /** What the rings were last drawn of. */
  private drawn: { readonly tokens: readonly MarkedToken[]; readonly color: number } = { tokens: [], color: 0 };

  constructor(private readonly layer: MeasureInkLayer) {}

  /** One part per ringed token, in the order they were given. */
  get rings(): readonly TokenRingPart[] {
    return this.parts;
  }

  /** Rings `tokens` in `color` at `zoom`; the rings of tokens no longer among them go. */
  show(tokens: readonly MarkedToken[], color: number, zoom: number): void {
    const ids = new Set(tokens.map((token) => token.id));
    for (const [id, ink] of this.inks) {
      if (ids.has(id)) continue;
      ink.destroy();
      this.inks.delete(id);
    }
    this.parts = tokens.map((token) => {
      let ink = this.inks.get(token.id);
      if (!ink) this.inks.set(token.id, (ink = new MeasureInk(this.layer)));
      if (this.alpha !== 1) ink.present(this.alpha, 1, ORIGIN);
      return { tokenId: token.id, layer: ink.shape };
    });
    this.drawn = { tokens, color };
    for (const token of tokens) {
      const ink = this.inks.get(token.id)!;
      ink.begin(zoom);
      this.ring(ink, token);
    }
  }

  /**
   * Stands as at `zoom` until the returned function puts it back, for a picture through a camera of
   * its own (`DrawnMeasure.standFor`): its strokes are in screen pixels (`MeasureInk.standFor`).
   */
  standFor(zoom: number): () => void {
    const restores = this.drawn.tokens.map((token) => {
      const ink = this.inks.get(token.id)!;
      return ink.standFor(zoom, () => this.ring(ink, token));
    });
    return () => restores.forEach((restore) => restore());
  }

  /** Inks the ring around `token` at the zoom `ink` was begun at. */
  private ring(ink: MeasureInk, token: MarkedToken): void {
    const { x, y } = ink.screen(token);
    const radius = ink.screen({ x: token.radius, y: 0 }).x + RING_GAP;
    ink.stroke((g) => { g.circle(x, y, radius); }, this.drawn.color);
  }

  /** Fades every ring to `alpha` with its measurement. */
  present(alpha: number): void {
    this.alpha = alpha;
    for (const ink of this.inks.values()) ink.present(alpha, 1, ORIGIN);
  }

  clear(): void {
    if (this.inks.size > 0) this.show([], 0, 1);
  }

  destroy(): void {
    this.clear();
  }
}
