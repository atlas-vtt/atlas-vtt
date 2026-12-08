import type { TFile, Vault } from 'obsidian';
import type { VideoTexture, VideoTextureHold } from '../../video/SharedVideoTextures';
import type { MapVideoMode } from '../../mosaicCanvas/video/mapVideoPlayback';
import { videoPoster } from '../../mosaicCanvas/video/videoPoster';
import { scaledToFit } from '../../decodedImage';
import { formatOf } from '../../../utils/assetFormats';
import { MAX_TOKEN_TEXTURE_SIZE, stillArt, type ArtFrames, type LoadedArt } from './loadedArt';

/** The first frame of a video of the vault as still art, at the token cap: for a video that cannot play here. */
export async function loadVideoStill(vault: Vault, file: TFile): Promise<LoadedArt> {
  const poster = await videoPoster(await vault.readBinary(file), formatOf(file.extension)?.mime ?? 'video/mp4');
  const scaled = await scaledToFit(poster, MAX_TOKEN_TEXTURE_SIZE);
  if (scaled) poster.close();
  return stillArt(scaled ?? poster, file.path);
}

interface Claim {
  readonly hold: VideoTextureHold;
  seen: boolean;
  /** What the claim last told its hold, which starts wanting no frames. */
  playing: boolean;
}

/** The claims on one video's frames. */
type Claims = Set<Claim>;

/**
 * Token videos of one view: one shared video per file however many tokens show it, which plays
 * while a token that shows it is seen and the view plays what moves on its map (`mapVideoMode`).
 */
export class TokenVideos {
  /** In the order they were loaded, which is the order they take the places to play in. */
  private readonly videos = new Set<Claims>();
  /** Until the view says otherwise, a video shows its first frame. */
  private mode: MapVideoMode = 'pause';

  /** `maxPlaying`: distinct videos that play at once (`tokenVideosPlaying`). */
  constructor(private readonly maxPlaying: number) {}

  /** The view's rule for what moves on its map: only `play` plays; `pause` and `poster` hold the frame shown. */
  setMode(mode: MapVideoMode): void {
    if (mode === this.mode) return;
    this.mode = mode;
    this.follow();
  }

  /**
   * The video `holder` holds (`vaultVideoHolder`) as art; rejects where it cannot be played or is
   * larger than `maxTextureSide`, the view renderer's largest texture side (null where it draws no video).
   */
  async load(holder: () => VideoTextureHold, maxTextureSide: () => number | null, label: string): Promise<LoadedArt> {
    const base = holder();
    let video: VideoTexture;
    try {
      video = await base.ready;
      const maxSide = maxTextureSide();
      if (maxSide === null || video.width > maxSide || video.height > maxSide) throw new Error(`The video ${label} cannot be drawn here.`);
    } catch (error) {
      base.release();
      throw error;
    }
    const claims: Claims = new Set();
    this.videos.add(claims);
    return {
      texture: video.texture,
      frames: (seen) => this.claim(claims, holder(), seen),
      destroy: () => {
        for (const claim of claims) claim.hold.release();
        claims.clear();
        this.videos.delete(claims);
        base.release();
        this.follow();
      },
    };
  }

  private claim(claims: Claims, hold: VideoTextureHold, seen: boolean): ArtFrames {
    const claim: Claim = { hold, seen, playing: false };
    claims.add(claim);
    this.follow();
    return {
      setSeen: (seen) => {
        if (claim.seen === seen) return;
        claim.seen = seen;
        this.follow();
      },
      release: () => {
        if (!claims.delete(claim)) return;
        hold.release();
        this.follow();
      },
    };
  }

  /**
   * Tells each claim whether it wants frames, where that changed: telling a hold costs its video an
   * update and a render. A video plays where a token that shows it is seen and a place is free.
   */
  private follow(): void {
    let places = this.mode === 'play' ? this.maxPlaying : 0;
    for (const claims of this.videos) {
      const plays = places > 0 && [...claims].some((claim) => claim.seen);
      if (plays) places--;
      for (const claim of claims) {
        const playing = plays && claim.seen;
        if (claim.playing === playing) continue;
        claim.playing = playing;
        claim.hold.setPlaying(playing);
      }
    }
  }
}
