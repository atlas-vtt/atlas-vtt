import { CanvasSource, Texture, type TextureSource } from 'pixi.js';
import { getDomHost } from '../../../host/dom';
import { drawInGreys } from '../../../utils/greys';

/** A moving picture in greys, for a colour to be multiplied into (`PictureHold.dyed`). */
export interface DyedHold {
  readonly texture: Texture;
  release(): void;
}

interface Dyed {
  holds: number;
  readonly texture: Texture;
  readonly stop: () => void;
}

const dyed = new Map<TextureSource, Dyed>();

/**
 * A copy of `source` in greys that takes each new frame, one for every token that shows the picture in a colour. Its
 * canvas is painted anew all the time, so it stays with the GPU, unlike one that is painted once (`textureCanvas`).
 */
function follow(source: TextureSource): Dyed | null {
  const { pixelWidth: width, pixelHeight: height } = source;
  const canvas = getDomHost().createCanvas(undefined, { width, height });
  const context = canvas.getContext('2d');
  if (!context) return null;
  const copy = new CanvasSource({ resource: canvas, autoGenerateMipmaps: true, scaleMode: 'linear' });
  const paint = (): void => {
    drawInGreys(context, source.resource as CanvasImageSource, width, height);
    copy.update();
  };
  paint();
  source.on('update', paint);
  // A canvas whose GPU process died comes back blank, and a picture that rests would stay so.
  canvas.addEventListener('contextrestored', paint);
  return {
    holds: 0,
    texture: new Texture({ source: copy }),
    stop: () => {
      source.off('update', paint);
      canvas.removeEventListener('contextrestored', paint);
    },
  };
}

/** Holds the greys of the moving picture `texture` shows; null where there is no canvas to make them on. */
export function holdDyed({ source }: Texture): DyedHold | null {
  const entry = dyed.get(source) ?? follow(source);
  if (!entry) return null;
  dyed.set(source, entry);
  entry.holds++;
  let released = false;
  return {
    texture: entry.texture,
    release: () => {
      if (released) return;
      released = true;
      if (--entry.holds > 0) return;
      dyed.delete(source);
      entry.stop();
      entry.texture.destroy(true);
    },
  };
}

/** How many moving pictures are followed in greys now, for tests that hold them to letting go. */
export const dyedPictureCount = (): number => dyed.size;
