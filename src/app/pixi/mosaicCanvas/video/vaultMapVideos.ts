import type { App } from 'obsidian';
import type { Application } from 'pixi.js';
import { maxTextureSide } from '../../lighting/engine/gpu';
import type { MosaicCanvasService } from '../MosaicCanvasService';
import type { MapVideoDeps } from './MapVideoSlot';
import { vaultVideoHolder } from '../../video/viewVideos';

/** How a view plays animated maps: through the view's own videos (`vaultVideoHolder`), which its tokens share. */
export function vaultMapVideos(app: App, service: MosaicCanvasService, pixi: Application): MapVideoDeps {
  return {
    hold: (file) => vaultVideoHolder(app.vault, pixi, file)(),
    // Null on a renderer without WebGL, which draws no video.
    maxTextureSize: () => maxTextureSide(pixi.renderer),
    // A video deleted since its map was shown is no video that failed: the scene shows the missing map once it loads again.
    reportStill: (file, problem) => {
      if (app.vault.getFileByPath(file.path)) service.reportVideoStill(file, problem);
    },
  };
}
