import { Texture, VideoSource } from 'pixi.js';
import type { OpenedVideo } from './videoElement';
import type { ArtFrameClock } from '../utils/artFrameClock';

/**
 * Which of a video's decoded frames its holder shows: every one (`'decoded'`, an animated map,
 * whose author chose its rate and which is the whole picture), or the newest on each frame of a
 * clock (token art, which takes its frames with everything else that moves on the map).
 */
export type VideoPace = 'decoded' | ArtFrameClock;

/** A playing video as a texture, shared by everyone who holds it. */
export interface VideoTexture {
  readonly texture: Texture;
  /** The video's own size in pixels. */
  readonly width: number;
  readonly height: number;
}

/** One holder's claim on a shared video. */
export interface VideoTextureHold {
  /** Resolves once the first frame is decoded; rejects where the video cannot be played. Never settles once released. */
  readonly ready: Promise<VideoTexture>;
  /** Whether this holder wants frames. The video plays while any of its holders wants them. */
  setPlaying(playing: boolean): void;
  /** Lets go. The last holder to let go pauses the video and frees its texture and memory. Once only. */
  release(): void;
}

interface Claim {
  wantsFrames: boolean;
  readonly pace: VideoPace;
  resolve(video: VideoTexture): void;
  reject(error: unknown): void;
}

/**
 * One video, opened once for all its holders. Its texture is updated only when a frame was decoded
 * (`requestVideoFrameCallback`), never per display frame, and each update asks for a render, which
 * the render scheduler cannot see by itself: a paused video costs none. While a holder that shows
 * every decoded frame wants frames, each decoded frame is shown at once (a 30 fps video costs 30
 * renders a second); otherwise the newest is shown on the clock's frames, frames decoded between
 * them dropped, and the render is the clock's, shared with all that moves on the map.
 */
class SharedVideo {
  private readonly claims = new Set<Claim>();
  private opened: { video: OpenedVideo; source: VideoSource; shared: VideoTexture } | null = null;
  private frameRequest: number | null = null;
  private playing = false;
  /** What the frames are shown on while the video plays; null while it does not. */
  private pacing: VideoPace | null = null;
  private stopFollowing: (() => void) | null = null;
  /** A frame was decoded since the clock last showed one. */
  private fresh = false;
  private closed = false;

  constructor(open: () => Promise<OpenedVideo>, private readonly requestRender: () => void, private readonly onClose: () => void) {
    open().then((video) => this.attach(video), (error: unknown) => this.fail(error));
  }

  hold(pace: VideoPace): VideoTextureHold {
    let claim!: Claim;
    const ready = new Promise<VideoTexture>((resolve, reject) => {
      claim = { wantsFrames: false, pace, resolve, reject };
    });
    this.claims.add(claim);
    if (this.opened) claim.resolve(this.opened.shared);
    return {
      ready,
      setPlaying: (playing) => {
        if (!this.claims.has(claim)) return;
        claim.wantsFrames = playing;
        this.follow();
      },
      release: () => {
        if (!this.claims.delete(claim)) return;
        if (this.claims.size > 0) this.follow();
        else if (this.opened) this.close();
      },
    };
  }

  private attach(video: OpenedVideo): void {
    // Everyone let go while it opened.
    if (this.claims.size === 0) {
      video.release();
      this.closed = true;
      this.onClose();
      return;
    }
    // The element has its first frame already, so its size is known. Not loaded by PIXI: its load
    // only waits for that and, should the video be closed meanwhile, rejects unhandled.
    const source = new VideoSource({ resource: video.element, autoPlay: false, autoLoad: false, alphaMode: 'premultiply-alpha-on-upload' });
    // The constructor always starts it updating itself; the frames are driven here instead.
    source.autoUpdate = false;
    const shared = { texture: new Texture({ source }), width: video.element.videoWidth, height: video.element.videoHeight };
    this.opened = { video, source, shared };
    for (const claim of this.claims) claim.resolve(shared);
    if (this.wanted()) this.follow();
  }

  private fail(error: unknown): void {
    this.closed = true;
    this.onClose();
    for (const claim of this.claims) claim.reject(error);
    this.claims.clear();
  }

  private wanted(): boolean {
    for (const claim of this.claims) if (claim.wantsFrames) return true;
    return false;
  }

  /** What the frames are shown on: every decoded frame where a holder that wants frames shows all, else the clock of one that wants them. */
  private paceWanted(): VideoPace | null {
    let pace: VideoPace | null = null;
    for (const claim of this.claims) {
      if (!claim.wantsFrames) continue;
      if (claim.pace === 'decoded') return 'decoded';
      pace ??= claim.pace;
    }
    return pace;
  }

  private setPacing(pace: VideoPace | null): void {
    if (pace === this.pacing) return;
    this.stopFollowing?.();
    this.stopFollowing = null;
    this.pacing = pace;
    this.fresh = false;
    if (pace !== null && pace !== 'decoded') this.stopFollowing = pace.follow(this.showNewest);
  }

  /** Plays while a holder wants frames, pauses on the frame shown otherwise, and shows the current frame. */
  private follow(): void {
    const opened = this.opened;
    if (!opened || this.closed) return;
    const wanted = this.wanted();
    this.setPacing(this.paceWanted());
    if (wanted !== this.playing) {
      this.playing = wanted;
      if (wanted) {
        this.watchFrames();
        opened.video.element.play().catch((error: unknown) => {
          // A pause or a new source while starting rejects the play; that is no failure.
          if (!(error instanceof DOMException && error.name === 'AbortError')) console.warn('[SharedVideoTextures] A video could not play:', error);
        });
      } else {
        opened.video.element.pause();
        this.stopWatching();
      }
    }
    opened.source.update();
    this.requestRender();
  }

  private close(): void {
    const opened = this.opened;
    if (!opened || this.closed) return;
    this.closed = true;
    this.stopWatching();
    this.setPacing(null);
    // The source pauses the element as it goes.
    opened.shared.texture.destroy(true);
    opened.video.release();
    this.onClose();
  }

  private watchFrames(): void {
    if (this.frameRequest === null && this.opened) this.frameRequest = this.opened.video.element.requestVideoFrameCallback(this.onFrame);
  }

  private stopWatching(): void {
    if (this.frameRequest === null || !this.opened) return;
    this.opened.video.element.cancelVideoFrameCallback(this.frameRequest);
    this.frameRequest = null;
  }

  private readonly onFrame = (): void => {
    this.frameRequest = null;
    if (this.closed || !this.opened) return;
    if (this.pacing === 'decoded') {
      this.opened.source.update();
      this.requestRender();
    } else {
      this.fresh = true;
    }
    if (this.playing) this.watchFrames();
  };

  /** On a frame of the clock: shows the newest decoded frame, if one came since the last. The upload reads the element's frame of the moment. */
  private readonly showNewest = (): boolean => {
    if (!this.fresh || this.closed || !this.opened) return false;
    this.fresh = false;
    this.opened.source.update();
    return true;
  };
}

/**
 * Videos as textures, each opened once however many hold it and closed when the last lets go.
 * One per view: the videos are made in its document and their frames ask for its renders.
 */
export class SharedVideoTextures {
  private readonly videos = new Map<string, SharedVideo>();

  constructor(private readonly requestRender: () => void) {}

  /**
   * Holds the video `key` names (a vault path, or a path with its size and time), opened with `open`
   * unless it is open or opening already, its frames shown at `pace`.
   */
  hold(key: string, open: () => Promise<OpenedVideo>, pace: VideoPace): VideoTextureHold {
    let video = this.videos.get(key);
    if (!video) {
      const created: SharedVideo = new SharedVideo(open, this.requestRender, () => {
        if (this.videos.get(key) === created) this.videos.delete(key);
      });
      this.videos.set(key, created);
      video = created;
    }
    return video.hold(pace);
  }
}
