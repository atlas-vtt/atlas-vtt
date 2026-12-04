import type { Container } from 'pixi.js';
import type { Point } from '../../types/visionTypes';
import type { Box } from '../../vision/polygonBounds';
import { BoxIndex } from '../viewCulling/boxIndex';
import type { CulledKind, ShownListener, ViewCuller } from '../viewCulling/ViewCuller';
import type { TokenGroupContainer } from './types';

/** The side of the index's cells in world pixels: a few medium tokens on a common grid. */
const CELL = 256;

export interface TokenBoxesDeps {
  sprite(tokenId: string): TokenGroupContainer | null;
  /** The UI drawn at the token's place beside its sprite (nameplate, bars, badges); null for a token without. */
  ui(tokenId: string): Container | null;
}

/**
 * Where each token is drawn on the map: the box around its art, turned any way, and the UI that
 * stands with it, kept as its sprite moves (a drag, a glide, a jump). A pointer and a marquee find
 * tokens by it, the view's culler draws or leaves them out by it, and whoever listens hears a
 * token come into view or leave it (`watch`). Tokens are measured when they are drawn anew and
 * when what they draw around themselves changes its size (`resized`), and only moved after: a move
 * is one step in the index.
 */
export class TokenBoxes {
  private readonly index = new BoxIndex<string>(CELL);
  /** Each token's box around its centre. */
  private readonly extents = new Map<string, Box>();
  private kind: CulledKind | null = null;
  private readonly listeners = new Set<ShownListener>();
  private readonly placed: Box = { minX: 0, minY: 0, maxX: 0, maxY: 0 };

  constructor(private readonly deps: TokenBoxesDeps) {}

  /** `tokenId` was drawn anew (made, resized, its UI redrawn): it is measured again where it stands. */
  drawn(tokenId: string): void {
    const extent = this.measure(tokenId);
    if (!extent) return;
    this.extents.set(tokenId, extent);
    this.file(tokenId, extent);
  }

  /**
   * What `tokenId` draws around itself may reach elsewhere: its handles came or went, its UI grew or
   * shrank (a selected token's keeps its size on screen, so it follows the zoom). A token on the map
   * is measured again; one that left it stays left.
   */
  resized(tokenId: string): void {
    if (this.extents.has(tokenId)) this.drawn(tokenId);
  }

  /** `tokenId`'s sprite stands somewhere else now. */
  moved(tokenId: string): void {
    const extent = this.extents.get(tokenId);
    if (extent) this.file(tokenId, extent);
  }

  /** `tokenId` left the map; its sprite may still play out its exit. */
  gone(tokenId: string): void {
    this.extents.delete(tokenId);
    if (!this.index.delete(tokenId)) return;
    if (this.kind) this.kind.removed(tokenId);
    else this.tell(tokenId, false);
  }

  /** Every token left, as when another map loads. */
  clear(): void {
    const filed = this.kind ? [] : [...this.index.keys()];
    this.extents.clear();
    this.index.clear();
    this.kind?.cleared();
    for (const tokenId of filed) this.tell(tokenId, false);
  }

  /** Whether `tokenId` is in view: some picture of the view may draw it. Without a culler every token on the map is. */
  shows(tokenId: string): boolean {
    return this.kind ? this.kind.shows(tokenId) : this.index.has(tokenId);
  }

  /**
   * Hears a token come into view (`shown`) or leave it, as `shows` tells: what should cost only
   * while a token may be seen (a video's decoding) follows it. A token that comes onto the map out
   * of view is heard of once it comes into view; one that leaves the map in view is heard to leave.
   */
  watch(listener: ShownListener): () => void {
    this.listeners.add(listener);
    return (): void => {
      this.listeners.delete(listener);
    };
  }

  /** The tokens drawn at `point`, with their UI, in no set order: whoever asks tests their discs. */
  at(point: Point): string[] {
    return this.index.at(point);
  }

  /** The tokens drawn where `box` is, with their UI, in no set order. */
  touching(box: Box): string[] {
    return this.index.touching(box);
  }

  /** Lets `culler` draw only the tokens its view shows, until the returned function draws them all again. */
  cullWith(culler: ViewCuller): () => void {
    this.kind?.release();
    const kind = culler.track({
      drawnIn: 'pictures',
      touching: (box) => this.index.touching(box),
      keys: () => this.index.keys(),
      cull: (tokenId, culled) => this.cull(tokenId, culled),
    });
    kind.watch((tokenId, shown) => this.tell(tokenId, shown));
    this.kind = kind;
    return (): void => {
      if (this.kind !== kind) return;
      this.kind = null;
      kind.release();
    };
  }

  private cull(tokenId: string, culled: boolean): void {
    const sprite = this.deps.sprite(tokenId);
    if (sprite && !sprite.destroyed) sprite.renderable = !culled;
    const ui = this.deps.ui(tokenId);
    if (ui && !ui.destroyed) ui.renderable = !culled;
  }

  private file(tokenId: string, extent: Box): void {
    const sprite = this.deps.sprite(tokenId);
    if (!sprite || sprite.destroyed) return;
    const { x, y } = sprite.position;
    const box = this.placed;
    box.minX = x + extent.minX;
    box.minY = y + extent.minY;
    box.maxX = x + extent.maxX;
    box.maxY = y + extent.maxY;
    const arrived = !this.index.has(tokenId);
    this.index.set(tokenId, box);
    if (this.kind) this.kind.placed(tokenId, box);
    else if (arrived) this.tell(tokenId, true);
  }

  private tell(tokenId: string, shown: boolean): void {
    for (const listener of this.listeners) listener(tokenId, shown);
  }

  /** The box around the token's centre that holds its art at any turn and its UI; null while it has no sprite. */
  private measure(tokenId: string): Box | null {
    const sprite = this.deps.sprite(tokenId);
    if (!sprite || sprite.destroyed) return null;
    const art = sprite.getLocalBounds();
    const radius = Math.max((sprite.tokenSize || 0) / 2, Math.hypot(Math.max(-art.minX, art.maxX), Math.max(-art.minY, art.maxY)));
    const box = { minX: -radius, minY: -radius, maxX: radius, maxY: radius };
    const ui = this.deps.ui(tokenId);
    if (ui && !ui.destroyed) {
      const drawn = ui.getLocalBounds();
      box.minX = Math.min(box.minX, drawn.minX);
      box.minY = Math.min(box.minY, drawn.minY);
      box.maxX = Math.max(box.maxX, drawn.maxX);
      box.maxY = Math.max(box.maxY, drawn.maxY);
    }
    return box;
  }
}
