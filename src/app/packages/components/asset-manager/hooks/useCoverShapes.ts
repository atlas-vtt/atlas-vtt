import { useEffect, useSyncExternalStore } from 'react';
import { coverShape, type CoverShape } from '../utils/coverFormats';

/**
 * The shapes of book covers, by the address their picture loads from: read from the picture's own size once it has
 * loaded, and kept while Atlas runs, so a grid shown again lays its books out at once. A cover whose picture failed
 * keeps the default shape until it is shown again, when it is asked for anew.
 */
class CoverShapes {
  private readonly shapes = new Map<string, CoverShape>();
  private readonly asked = new Set<string>();
  private readonly listeners = new Set<() => void>();
  private version = 0;

  get(url: string): CoverShape | undefined {
    return this.shapes.get(url);
  }

  /** Reads the shape of each cover not asked for before. */
  read(urls: readonly string[]): void {
    for (const url of urls) {
      if (url === '' || this.asked.has(url)) continue;
      this.asked.add(url);
      const image = new Image();
      image.onload = (): void => this.set(url, coverShape(image.naturalWidth, image.naturalHeight));
      image.onerror = (): void => { this.asked.delete(url); };
      image.src = url;
    }
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  readonly getVersion = (): number => this.version;

  private set(url: string, shape: CoverShape): void {
    this.shapes.set(url, shape);
    this.version++;
    for (const listener of [...this.listeners]) listener();
  }
}

export const coverShapes = new CoverShapes();

/** Reads the shapes of the covers at `urls`; returns a number that moves on whenever a shape was read. */
export function useCoverShapes(urls: readonly string[]): number {
  const version = useSyncExternalStore(coverShapes.subscribe, coverShapes.getVersion);
  const key = urls.join('\n');
  useEffect(() => {
    coverShapes.read(key.split('\n'));
  }, [key]);
  return version;
}
