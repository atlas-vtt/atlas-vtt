import type { App } from 'obsidian';
import { portraitSrc } from '../../utils/portraitSrc';

/**
 * Where the GM's online panels (the dock's tokens, the log's speakers and pictures) show art of the
 * vault from: as every place outside the canvas does (`portraitSrc`), a video by its first frame,
 * empty until that is taken (`onArtStill` tells when).
 */
export function gmImageSrc(app: App): (path: string) => string {
  return (path) => portraitSrc(app, path) ?? '';
}
