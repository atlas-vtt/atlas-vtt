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
    // Cached via observers so each video frame never reads layout (`clientWidth`) and forces reflow.
    let cssWidth = 0;
    let cssHeight = 0;
    const syncSize = (width: number, height: number): void => {
      cssWidth = width;
      cssHeight = height;
    };
    const paint = (source: HTMLVideoElement): void => {
      opaque ??= isOpaqueFrame(source);
      if (opaque) return;
      const dpr = window.devicePixelRatio || 1;
      const width = Math.round(cssWidth * dpr);
      const height = Math.round(cssHeight * dpr);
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
    const resizer = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(([entry]) => {
        if (entry) syncSize(entry.contentRect.width, entry.contentRect.height);
      })
      : null;
    resizer?.observe(element);
    const watcher = new IntersectionObserver((entries) => {
      const hit = entries.find((entry) => entry.isIntersecting);
      if (hit) {
        if (cssWidth === 0 || cssHeight === 0) syncSize(hit.boundingClientRect.width, hit.boundingClientRect.height);
        stop ??= followVideo(video, paint);
      } else {
        stop?.();
        stop = null;
      }
    });
    watcher.observe(element);
    return () => {
      resizer?.disconnect();
      watcher.disconnect();
      stop?.();
    };
  }, [video, colour]);
  return <canvas ref={canvas} className="atlas-token-portrait__moving" aria-hidden />;
}
