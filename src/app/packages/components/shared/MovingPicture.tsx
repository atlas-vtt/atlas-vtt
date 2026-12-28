import React, { useEffect, useRef } from 'react';
import { isOpaqueFrame } from '../../../utils/opaqueFrame';
import { drawInGreys } from '../../../utils/greys';
import { followVideo } from './sharedVideo';

interface MovingPictureProps {
  /** The video's address. */
  readonly video: string;
  /** Dyes it as the map dyes a ring: multiplied into its greys. */
  readonly colour: string | null;
  /** Hears its first frame drawn: the still it lies over can go. */
  readonly onShown: () => void;
}

/** A video of a look on a card, drawn where its still lies while it is on screen. */
export function MovingPicture({ video, colour, onShown }: MovingPictureProps): React.JSX.Element {
  const canvas = useRef<HTMLCanvasElement>(null);
  const shown = useRef(onShown);
  shown.current = onShown;
  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext('2d');
    if (!element || !context) return undefined;
    let opaque: boolean | null = null;
    const paint = (source: HTMLVideoElement): void => {
      opaque ??= isOpaqueFrame(source);
      if (opaque) return;
      const width = Math.round(element.clientWidth * window.devicePixelRatio);
      const height = Math.round(element.clientHeight * window.devicePixelRatio);
      if (width === 0 || height === 0) return;
      if (element.width !== width || element.height !== height) Object.assign(element, { width, height });
      if (colour === null) {
        context.globalCompositeOperation = 'copy';
        context.drawImage(source, 0, 0, width, height);
      } else {
        drawInGreys(context, source, width, height, colour);
      }
      shown.current();
    };
    let stop: (() => void) | null = null;
    const watcher = new IntersectionObserver((entries) => {
      const visible = entries.some((entry) => entry.isIntersecting);
      if (visible) stop ??= followVideo(video, paint);
      else {
        stop?.();
        stop = null;
      }
    });
    watcher.observe(element);
    return () => {
      watcher.disconnect();
      stop?.();
    };
  }, [video, colour]);
  return <canvas ref={canvas} className="atlas-token-portrait__moving" aria-hidden />;
}
