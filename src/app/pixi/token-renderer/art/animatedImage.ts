import { CanvasSource, Texture } from 'pixi.js';
import { fitWithin } from '../../../imageProcessing/imageLayout';
import { textureCanvas } from '../../utils/textureCanvas';
import type { VideoTexture, VideoTextureHold } from '../../video/SharedVideoTextures';
import type { ArtFrameClock, FrameTicker } from '../../utils/artFrameClock';
import { frameTime } from '../../utils/animationFrames';

const ascii = (bytes: Uint8Array, at: number, length: number): string => String.fromCharCode(...bytes.subarray(at, at + length));

/**
 * Whether the bytes of an image may hold more than one frame, read from its header alone: any GIF
 * (its decoder tells), a WebP whose extended header has the animation flag, a PNG with an animation
 * chunk before its image data (APNG). A still answers false without being decoded twice.
 */
export function mayBeAnimated(buffer: ArrayBuffer): boolean {
  const bytes = new Uint8Array(buffer);
  if (ascii(bytes, 0, 4) === 'GIF8') return true;
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') return ascii(bytes, 12, 4) === 'VP8X' && ((bytes[20] ?? 0) & 0x02) !== 0;
  if (bytes[0] !== 0x89 || ascii(bytes, 1, 3) !== 'PNG') return false;
  const view = new DataView(buffer);
  for (let at = 8; at + 8 <= bytes.length;) {
    const type = ascii(bytes, at + 4, 4);
    if (type === 'acTL') return true;
    if (type === 'IDAT') return false;
    at += 12 + view.getUint32(at);
  }
  return false;
}

/** Whether this browser decodes images frame by frame (WebCodecs' `ImageDecoder`). */
export function decodesAnimatedImages(): boolean {
  return typeof ImageDecoder === 'function';
}

/** What an animated image plays on: the view's ticker, which times its decoding, and the clock its frames show on. */
export interface AnimationClock {
  readonly ticker: FrameTicker;
  readonly frames: ArtFrameClock;
}

interface Claim {
  wantsFrames: boolean;
}

/**
 * An animated image playing on a texture of its own, shared by everyone who holds it as a video
 * is (`VideoTextureHold`): it plays while a holder wants frames. Each frame is decoded when it is
 * due, at the file's own rate, and the newest is drawn over the one shown on the clock's next frame
 * (`ArtFrameClock`), a frame decoded before it dropped; so it holds the file, one canvas of the
 * shown frame, one decoded frame waiting and one being decoded, at most `maxSide` a side: never all its frames.
 */
export class AnimatedImage {
  private readonly claims = new Set<Claim>();
  private readonly shown: VideoTexture;
  private next = 1;
  private due = 0;
  private decoding = false;
  /** The newest decoded frame, waiting for a frame of the clock. */
  private waiting: VideoFrame | null = null;
  private stopShowing: (() => void) | null = null;
  private playing = false;
  private closed = false;

  private constructor(
    private readonly decoder: ImageDecoder,
    private readonly frameCount: number,
    private readonly drawn: { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D },
    private readonly clock: AnimationClock,
    label: string,
  ) {
    const source = new CanvasSource({ resource: drawn.canvas, scaleMode: 'linear', label });
    this.shown = { texture: new Texture({ source, label }), width: drawn.canvas.width, height: drawn.canvas.height };
  }

  /** The animated image of `bytes`, its first frame drawn; null for one of a single frame, which is a still. */
  static async open(bytes: ArrayBuffer, mime: string, maxSide: number, clock: AnimationClock, label: string): Promise<AnimatedImage | null> {
    const decoder = new ImageDecoder({ data: bytes, type: mime });
    try {
      await decoder.tracks.ready;
      const track = decoder.tracks.selectedTrack;
      if (!track?.animated || track.frameCount < 2) {
        decoder.close();
        return null;
      }
      const { image } = await decoder.decode({ frameIndex: 0 });
      const size = fitWithin({ width: image.displayWidth, height: image.displayHeight }, maxSide, maxSide);
      const drawn = textureCanvas(size.width, size.height);
      if (!drawn) {
        image.close();
        throw new Error('Could not create a drawing surface for the image.');
      }
      const animated = new AnimatedImage(decoder, track.frameCount, drawn, clock, label);
      animated.draw(image);
      return animated;
    } catch (error) {
      decoder.close();
      throw error;
    }
  }

  hold(): VideoTextureHold {
    const claim: Claim = { wantsFrames: false };
    this.claims.add(claim);
    return {
      ready: Promise.resolve(this.shown),
      setPlaying: (playing) => {
        if (!this.claims.has(claim)) return;
        claim.wantsFrames = playing;
        this.follow();
      },
      release: () => {
        if (!this.claims.delete(claim)) return;
        if (this.claims.size > 0) this.follow();
        else this.close();
      },
    };
  }

  private follow(): void {
    const wanted = [...this.claims].some((claim) => claim.wantsFrames);
    if (wanted === this.playing || this.closed) return;
    this.playing = wanted;
    if (wanted) {
      this.due = 0;
      this.clock.ticker.add(this.tick);
      this.stopShowing = this.clock.frames.follow(this.showNewest);
    } else {
      this.stopPlaying();
    }
  }

  private stopPlaying(): void {
    this.clock.ticker.remove(this.tick);
    this.stopShowing?.();
    this.stopShowing = null;
  }

  private readonly tick = (): void => {
    const now = frameTime(this.clock.ticker);
    if (this.decoding || now < this.due) return;
    this.decoding = true;
    const frameIndex = this.next;
    this.decoder.decode({ frameIndex }).then(({ image }) => {
      this.decoding = false;
      if (this.closed) {
        image.close();
        return;
      }
      // A frame's duration is in microseconds; one under 20 ms plays at 100 ms, as browsers show GIFs.
      const ms = (image.duration ?? 0) / 1000;
      this.due = now + (ms >= 20 ? ms : 100);
      this.next = (frameIndex + 1) % this.frameCount;
      this.waiting?.close();
      this.waiting = image;
    }, (error: unknown) => {
      this.decoding = false;
      // Closing the decoder ends the decode it was doing.
      if (this.closed) return;
      console.warn('[AnimatedImage] A frame could not be decoded:', error);
      this.clock.ticker.remove(this.tick);
    });
  };

  private readonly showNewest = (): boolean => {
    const frame = this.waiting;
    if (!frame) return false;
    this.waiting = null;
    this.draw(frame);
    return true;
  };

  /** Draws `frame` over the shown one and frees it. */
  private draw(frame: VideoFrame): void {
    const { canvas, context } = this.drawn;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(frame, 0, 0, canvas.width, canvas.height);
    frame.close();
    this.shown.texture.source.update();
  }

  private close(): void {
    if (this.closed) return;
    this.closed = true;
    this.stopPlaying();
    this.waiting?.close();
    this.waiting = null;
    this.decoder.close();
    this.shown.texture.destroy(true);
  }
}
