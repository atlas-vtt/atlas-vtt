import { Container, Sprite } from 'pixi.js';
import type { TFile } from 'obsidian';
import { destroyTree } from '../../utils/destroyTree';
import { SharedVideoTextures, type VideoTexture, type VideoTextureHold } from '../../video/SharedVideoTextures';
import type { MapVideoMode } from './mapVideoPlayback';
import type { OpenedVideo } from '../../video/videoElement';

/** Why an animated map shows its poster only. */
export type MapVideoProblem =
  | { kind: 'too-large'; width: number; height: number; maxSide: number }
  | { kind: 'unplayable'; error: unknown };

/** What a map image plays its videos through. */
export interface MapVideoDeps {
  /** Reads the file and makes its video in the view's document. */
  open(file: TFile): Promise<OpenedVideo>;
  /** The largest texture side the view's renderer draws; null where it draws no video (Canvas 2D). */
  maxTextureSize(): number | null;
  /** Tells the GM, once per file and session, why the map shows its first frame only. */
  reportStill(file: TFile, problem: MapVideoProblem): void;
}

interface Shown {
  file: TFile;
  key: string;
  size: { width: number; height: number };
  hold: VideoTextureHold | null;
  /** The video over the image, in the image's own pixels, so the alignment's stretch and turn apply to it as to the tesserae. */
  sprite: Sprite | null;
  /** `still`: it cannot play here and is not tried again until another map is shown. */
  state: 'idle' | 'opening' | 'ready' | 'still';
}

function noop(): void {}

/**
 * The video of the animated map a map image shows, if any, in `container` above its tesserae. The
 * video is opened only once it plays; until then the poster beneath it shows.
 */
export class MapVideoSlot {
  readonly container = new Container({ label: 'map-video', eventMode: 'none', interactiveChildren: false });
  private shown: Shown | null = null;
  private mode: MapVideoMode = 'pause';
  private readonly videos: SharedVideoTextures;

  constructor(private readonly deps: MapVideoDeps | undefined, private readonly requestRender: () => void) {
    this.videos = new SharedVideoTextures(requestRender);
  }

  /** Plays `file` over an image of `size` pixels; null shows none. The same file again keeps its video. */
  show(file: TFile | null, size: { width: number; height: number }): void {
    const key = file ? `${file.path}|${file.stat.size}|${file.stat.mtime}` : null;
    if (key !== null && this.shown?.key === key) {
      this.shown.size = size;
      this.shown.sprite?.setSize(size.width, size.height);
      return;
    }
    this.clear();
    if (!file || key === null || !this.deps) return;
    this.shown = { file, key, size, hold: null, sprite: null, state: 'idle' };
    this.openIfWanted();
  }

  setMode(mode: MapVideoMode): void {
    if (mode === this.mode) return;
    this.mode = mode;
    if (this.shown) this.applyMode(this.shown);
    this.openIfWanted();
  }

  /** Hides the video for one render of a picture of the scene (a thumbnail), which shows the poster; returns what shows it again. */
  hideFor(): () => void {
    const sprite = this.shown?.sprite;
    if (!sprite?.visible) return noop;
    sprite.visible = false;
    return (): void => {
      if (!sprite.destroyed) sprite.visible = true;
    };
  }

  clear(): void {
    const shown = this.shown;
    this.shown = null;
    if (!shown) return;
    if (shown.sprite) destroyTree(shown.sprite);
    shown.hold?.release();
    if (shown.sprite) this.requestRender();
  }

  destroy(): void {
    this.clear();
    destroyTree(this.container);
  }

  private openIfWanted(): void {
    const shown = this.shown;
    const deps = this.deps;
    // Opened once it plays: a scene loaded in a hidden view, or with animation off, reads only its poster.
    if (!shown || !deps || shown.state !== 'idle' || this.mode !== 'play') return;
    shown.state = 'opening';
    // A hold released with its map never settles, so these only run for the map still shown.
    const hold = this.videos.hold(shown.key, () => deps.open(shown.file));
    shown.hold = hold;
    hold.ready.then(
      (video) => this.attach(shown, video, deps),
      (error: unknown) => {
        this.letGo(shown);
        deps.reportStill(shown.file, { kind: 'unplayable', error });
      },
    );
  }

  private attach(shown: Shown, video: VideoTexture, deps: MapVideoDeps): void {
    const maxSide = deps.maxTextureSize();
    const { width, height } = video;
    if (maxSide === null || width > maxSide || height > maxSide) {
      this.letGo(shown);
      if (maxSide !== null) deps.reportStill(shown.file, { kind: 'too-large', width, height, maxSide });
      return;
    }
    const sprite = new Sprite({ texture: video.texture, label: 'map-video', eventMode: 'none' });
    sprite.setSize(shown.size.width, shown.size.height);
    shown.sprite = sprite;
    shown.state = 'ready';
    this.container.addChild(sprite);
    this.applyMode(shown);
  }

  /** Gives the video up for a map that cannot play it here. */
  private letGo(shown: Shown): void {
    shown.hold?.release();
    shown.hold = null;
    shown.state = 'still';
  }

  private applyMode(shown: Shown): void {
    if (!shown.sprite || !shown.hold) return;
    shown.sprite.visible = this.mode !== 'poster';
    shown.hold.setPlaying(this.mode === 'play');
  }
}
