import type { Texture } from 'pixi.js';
import type { PictureRef, ShownRing } from '../../../tokenLooks/shownLook';
import { holdDyed, type DyedHold } from './dyedFrames';
import { isDyed } from './lookPictures';
import type { MovingHold, MovingPictures } from './movingPictures';

interface Moving {
  readonly hold: MovingHold;
  /** Null until its first frame is there, and while it does not play. */
  texture: Texture | null;
}

const nameOf = (picture: PictureRef): string =>
  picture.kind === 'vault' ? picture.path : picture.kind === 'asset' ? picture.ref.hash : picture.ringId;

/**
 * A moving picture shown small needs its smaller copies as a still does, or its detail flickers as it moves. The next
 * draw uploads it with them.
 */
export function withSmallerCopies({ source }: Texture): void {
  if (source.autoGenerateMipmaps) return;
  source.autoGenerateMipmaps = true;
  source.unload();
}

/**
 * The moving pictures of one token's look: asked for while the look is drawn, held as long as the look last drawn shows
 * them, and drawn in the still's place once a frame is there (`redraw`).
 */
export class LookMotion {
  private player: MovingPictures | null = null;
  private seen = true;
  private shown = new Map<string, Moving>();
  private greys = new Map<Texture, DyedHold>();
  private before = { shown: this.shown, greys: this.greys };

  constructor(private readonly redraw: () => void) {}

  /** Plays by `player` from the next drawing on. */
  play(player: MovingPictures): void {
    this.player = player;
  }

  /** Whether the token is in view: its pictures ask for frames only then. */
  setSeen(seen: boolean): void {
    this.seen = seen;
    for (const { hold } of this.shown.values()) hold.setSeen(seen);
  }

  /** Begins a drawing: what it does not ask for again, `drawn` lets go of. */
  begin(): void {
    this.before = { shown: this.shown, greys: this.greys };
    this.shown = new Map();
    this.greys = new Map();
  }

  /** Ends a drawing: what only the one before showed is let go of, now that nothing draws it. */
  drawn(): void {
    const { shown, greys } = this.before;
    for (const [texture, hold] of greys) if (this.greys.get(texture) !== hold) hold.release();
    for (const [name, moving] of shown) if (this.shown.get(name) !== moving) moving.hold.release();
  }

  /** The moving picture `picture` names, once it can be drawn; null until then and where there is none: its still shows. */
  picture(picture: PictureRef | null): Texture | null {
    if (!picture) return null;
    const name = nameOf(picture);
    const moving = this.shown.get(name) ?? this.before.shown.get(name) ?? this.open(picture);
    if (!moving) return null;
    this.shown.set(name, moving);
    return moving.texture;
  }

  /** The moving picture of `ring` for `tint`, a colour on its greys; null where its still shows. */
  ring(ring: ShownRing, tint: number): Texture | null {
    const texture = this.picture(ring.animation);
    return texture && isDyed(ring, tint) ? this.dyed(texture) : texture;
  }

  /** `texture`, a moving picture, in greys that follow its frames. */
  private dyed(texture: Texture): Texture {
    const hold = this.greys.get(texture) ?? this.before.greys.get(texture) ?? holdDyed(texture);
    if (!hold) return texture;
    this.greys.set(texture, hold);
    return hold.texture;
  }

  /** Lets go of everything; called again it does nothing. */
  destroy(): void {
    this.player = null;
    this.begin();
    this.drawn();
  }

  private open(picture: PictureRef): Moving | null {
    const hold = this.player?.hold(picture);
    if (!hold) return null;
    const moving: Moving = { hold, texture: null };
    hold.setSeen(this.seen);
    const show = (texture: Texture | null): void => {
      if (![...this.shown.values()].includes(moving)) return;
      if (texture) withSmallerCopies(texture);
      moving.texture = texture;
      this.redraw();
    };
    hold.onReplaced(show);
    void hold.texture.then((texture) => { if (texture && !moving.texture) show(texture); });
    return moving;
  }
}
