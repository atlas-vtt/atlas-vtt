import type { Texture, TextureSource } from 'pixi.js';

/** Sources seen showing a new frame: art that moves (a video, an animated image), which a composed picture would freeze. */
const moving = new WeakSet<TextureSource>();

/** Whether `art` was seen to move. */
export const movesOnItsOwn = (art: Texture): boolean => moving.has(art.source);

/**
 * Watches art drawn through a composed picture for its first new frame: from then on it is cut as it is drawn
 * (`cutPart`), so a video or an animated image keeps moving inside a ring's shape and under its mask.
 */
export class ArtMotion {
  private watched: { source: TextureSource; stop: () => void } | null = null;

  /** `onMoved` hears of the first new frame. */
  constructor(private readonly onMoved: () => void) {}

  watch(art: Texture | null): void {
    const source = art && !movesOnItsOwn(art) ? art.source : null;
    if (this.watched?.source === source) return;
    this.watched?.stop();
    this.watched = null;
    if (!source) return;
    const moved = (): void => {
      moving.add(source);
      this.watch(null);
      this.onMoved();
    };
    source.once('update', moved);
    this.watched = { source, stop: () => source.off('update', moved) };
  }
}
