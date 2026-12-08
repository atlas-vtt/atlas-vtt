import { vi } from 'vitest';
import { getDomHost } from '../../src/app/host/dom';

/** Four bytes a texel or canvas pixel: the fog's canvases and textures are RGBA8. */
const BYTES = 4;

export interface ByteMeter {
  /** Bytes held now. */
  held(): number;
}

export interface TextureMeter extends ByteMeter {
  /** Bytes uploaded into textures since the meter started. */
  uploaded(): number;
  stop(): void;
}

function sizeOf(source: unknown): [number, number] {
  if (typeof source !== 'object' || source === null) return [0, 0];
  const width: unknown = Reflect.get(source, 'width');
  const height: unknown = Reflect.get(source, 'height');
  return typeof width === 'number' && typeof height === 'number' ? [width, height] : [0, 0];
}

/**
 * What `gl` holds in 2D textures and uploads into them, from its own calls from now on: each
 * texture's size as its last allocation gave it, and every texel an upload sent.
 */
export function meterTextures(gl: WebGL2RenderingContext): TextureMeter {
  let unit: number = gl.TEXTURE0;
  const bound = new Map<number, WebGLTexture | null>();
  const sizes = new Map<WebGLTexture, number>();
  let uploaded = 0;
  const undo: Array<() => void> = [];
  const watch = (name: string, seen: (args: unknown[]) => void): void => {
    const original: unknown = Reflect.get(gl, name);
    if (typeof original !== 'function') throw new Error(`No ${name} on the context`);
    Reflect.set(gl, name, (...args: unknown[]): unknown => {
      seen(args);
      return Reflect.apply(original, gl, args);
    });
    undo.push(() => Reflect.set(gl, name, original));
  };
  const allocate = (bytes: number): void => {
    const texture = bound.get(unit);
    if (texture) sizes.set(texture, bytes);
  };
  watch('activeTexture', ([next]) => { unit = next as number; });
  watch('bindTexture', ([target, texture]) => { if (target === gl.TEXTURE_2D) bound.set(unit, texture as WebGLTexture | null); });
  watch('deleteTexture', ([texture]) => { sizes.delete(texture as WebGLTexture); });
  watch('texStorage2D', (args) => allocate((args[3] as number) * (args[4] as number) * BYTES));
  watch('texImage2D', (args) => {
    if (args[0] !== gl.TEXTURE_2D) return;
    const [width, height] = args.length === 6 ? sizeOf(args[5]) : [args[3] as number, args[4] as number];
    allocate(width * height * BYTES);
    const data = args[args.length - 1];
    if (data !== null && data !== undefined && typeof data !== 'number') uploaded += width * height * BYTES;
  });
  watch('texSubImage2D', (args) => {
    const [width, height] = args.length === 7 ? sizeOf(args[6]) : [args[4] as number, args[5] as number];
    uploaded += width * height * BYTES;
  });
  return {
    held: () => [...sizes.values()].reduce((sum, bytes) => sum + bytes, 0),
    uploaded: () => uploaded,
    stop: () => { while (undo.length) undo.pop()!(); },
  };
}

/** What the canvases made through the DOM host from now on hold, at their size now. */
export function meterCanvases(): ByteMeter {
  const host = getDomHost();
  const make = host.createCanvas.bind(host);
  const canvases = new Set<HTMLCanvasElement>();
  vi.spyOn(host, 'createCanvas').mockImplementation((doc, size) => {
    const canvas = make(doc, size);
    canvases.add(canvas);
    return canvas;
  });
  return { held: () => [...canvases].reduce((sum, canvas) => sum + canvas.width * canvas.height * BYTES, 0) };
}

/** Bytes as megabytes of a million, as the measurements are reported. */
export const megabytes = (bytes: number): string => (bytes / 1e6).toFixed(1);
