import { useEffect, useMemo, useState } from 'react';
import { getDomHost } from '../../../host/dom';
import type { PortraitLook } from '../../../tokenLooks/portraitLayout';
import type { PictureRef } from '../../../tokenLooks/shownLook';
import { extensionOf, takesExtension } from '../../../utils/assetFormats';
import { prefersReducedMotion } from '../../../utils/motion';

/** A look whose rings and effects move where they can: animated images in the stills' place, videos by address, which no stylesheet paints. */
export interface MovingLook {
  readonly look: PortraitLook;
  /** The ring's video; null where it has none. */
  readonly ringVideo: string | null;
  /** Each effect's video, by its place in the look. */
  readonly effectVideos: readonly (string | null)[];
}

const isVideo = (picture: PictureRef): boolean => picture.kind === 'vault' && takesExtension('token-video', extensionOf(picture.path));

/** Of `urls`, those whose pictures are decoded: a background that names one before that shows nothing meanwhile. */
function useDecoded(urls: readonly string[]): ReadonlySet<string> {
  const [decoded, setDecoded] = useState<ReadonlySet<string>>(() => new Set());
  const key = urls.join('\n');
  useEffect(() => {
    let wanted = true;
    for (const url of new Set(urls)) {
      const image = new Image();
      image.src = url;
      image.decode().then(() => { if (wanted) setDecoded((before) => new Set(before).add(url)); }, () => undefined);
    }
    return () => { wanted = false; };
    // The addresses are the key; the list is made anew at every render.
  }, [key]);
  return decoded;
}

/** `look` as it moves on a card or a tile: its stills until what moves is there, and for good where the GM asks for less motion or `moving` is false. */
export function useMovingLook(look: PortraitLook, moving: boolean): MovingLook {
  const { ring, effects } = look.shown;
  const plays = moving && !prefersReducedMotion(getDomHost().activeDocument().body);
  const urlOf = (picture: PictureRef | null | undefined): string | null => (plays && picture ? look.pictureUrl(picture) : null);
  const ringUrl = urlOf(ring?.animation);
  const effectUrls = effects.map((effect) => urlOf(effect.animation));
  const videoOf = (picture: PictureRef | null | undefined, url: string | null): string | null => (picture && isVideo(picture) ? url : null);
  const ringVideo = videoOf(ring?.animation, ringUrl);
  const effectVideos = effects.map((effect, index) => videoOf(effect.animation, effectUrls[index] ?? null));
  const images = [ringVideo ? null : ringUrl, ...effectUrls.map((url, index) => (effectVideos[index] ? null : url))];
  const decoded = useDecoded(images.filter((url) => url !== null));
  const ready = images.map((url) => url !== null && decoded.has(url));
  const readyKey = ready.join();
  return useMemo(() => ({
    look: ready.includes(true)
      ? {
        ...look,
        shown: {
          ...look.shown,
          ring: ring && ready[0] ? { ...ring, picture: ring.animation! } : ring,
          effects: effects.map((effect, index) => (ready[index + 1] ? { ...effect, picture: effect.animation! } : effect)),
        },
      }
      : look,
    ringVideo,
    effectVideos,
  }), [look, readyKey, ringVideo, effectVideos.join('\n')]);
}
