import type { Application } from 'pixi.js';
import type { TFile, Vault } from 'obsidian';
import { requestRender } from '../RenderScheduler';
import { formatOf } from '../../utils/assetFormats';
import { SharedVideoTextures, type VideoPace, type VideoTextureHold } from './SharedVideoTextures';
import { openVideoElement, type OpenedVideo } from './videoElement';

// One set per view (its app), so its animated map and its tokens open a file once between them.
const VIEW_VIDEOS = new WeakMap<Application, SharedVideoTextures>();

function videosOf(pixi: Application): SharedVideoTextures {
  let videos = VIEW_VIDEOS.get(pixi);
  if (!videos) {
    videos = new SharedVideoTextures(() => requestRender(pixi));
    VIEW_VIDEOS.set(pixi, videos);
  }
  return videos;
}

/** What names a video file's content: a changed file is another video. */
export function videoFileKey(file: TFile): string {
  return `${file.path}|${file.stat.size}|${file.stat.mtime}`;
}

/**
 * What holds the vault video `file`, as it is now, in the view `pixi` draws: read through the vault,
 * never a resource URL, made in the document of the view's canvas, and shared with everything else
 * in the view that shows it. Each call of the holder is one more hold on the same video, also after the file changed,
 * its frames shown at `pace`.
 */
export function vaultVideoHolder(vault: Vault, pixi: Application, file: TFile, pace: VideoPace): () => VideoTextureHold {
  const key = videoFileKey(file);
  const open = async (): Promise<OpenedVideo> =>
    openVideoElement(pixi.canvas.ownerDocument, await vault.readBinary(file), formatOf(file.extension)?.mime ?? 'video/mp4');
  return () => videosOf(pixi).hold(key, open, pace);
}
