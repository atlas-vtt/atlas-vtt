import { getDomHost } from '../host/dom';

/** The side a frame is read at. */
const PROBE = 16;

/**
 * Whether the frame `video` shows is opaque all over. What moves over a token always has something see-through, so one
 * that comes out opaque was played by a browser that drops a WebM's transparency, as Safari does (WebKit bug 275908),
 * and would hide its token under a black square.
 */
export function isOpaqueFrame(video: HTMLVideoElement): boolean {
  const context = getDomHost().createCanvas(undefined, { width: PROBE, height: PROBE }).getContext('2d', { willReadFrequently: true });
  if (!context) return false;
  context.drawImage(video, 0, 0, PROBE, PROBE);
  let data: Uint8ClampedArray;
  try {
    ({ data } = context.getImageData(0, 0, PROBE, PROBE));
  } catch {
    // A video of another origin keeps its pixels to itself: it is drawn as it is.
    return false;
  }
  for (let i = 3; i < data.length; i += 4) if (data[i]! < 250) return false;
  return true;
}
