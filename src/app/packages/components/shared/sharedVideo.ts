import { getDomHost } from '../../../host/dom';

/** Paints the frame `video` shows now. */
type Paint = (video: HTMLVideoElement) => void;

interface Playing {
  readonly video: HTMLVideoElement;
  readonly paints: Set<Paint>;
}

const playing = new Map<string, Playing>();

function play(url: string): Playing {
  const video = getDomHost().createVideo(getDomHost().activeDocument());
  Object.assign(video, { crossOrigin: 'anonymous', muted: true, loop: true, playsInline: true, src: url });
  const entry: Playing = { video, paints: new Set() };
  const shown = (): void => {
    if (playing.get(url) !== entry) return;
    for (const paint of entry.paints) paint(video);
    video.requestVideoFrameCallback(shown);
  };
  video.requestVideoFrameCallback(shown);
  video.play().catch((error: unknown) => {
    // Let go of while it started.
    if (!(error instanceof DOMException && error.name === 'AbortError')) console.warn('[Portraits] A moving ring shows its still:', error);
  });
  return entry;
}

/** Plays the video at `url` for `paint`, once however many cards show it; the last to stop it frees it. */
export function followVideo(url: string, paint: Paint): () => void {
  const entry = playing.get(url) ?? play(url);
  playing.set(url, entry);
  entry.paints.add(paint);
  return () => {
    if (!entry.paints.delete(paint) || entry.paints.size > 0) return;
    playing.delete(url);
    entry.video.pause();
    entry.video.removeAttribute('src');
    entry.video.load();
  };
}
