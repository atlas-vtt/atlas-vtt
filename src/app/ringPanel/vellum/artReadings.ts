import { useEffect, useState } from 'react';
import { readArtSurface, type ArtSurface } from '../../imageProcessing/imageProcessing';

/** A token's art as vellum reads it: a still picture of it, and whether the art itself moves (a video, an animation). */
export interface ArtStill {
  readonly still: Blob;
  readonly moving: boolean;
}

/** Art to read, named by `key` (an address or a vault path), loaded only where it has not been read. */
export interface ArtSource {
  readonly key: string;
  readonly load: () => Promise<ArtStill>;
}

/** What art shows vellum through, and the art as vellum shows it: on paper, cut out of it. */
export interface ArtReading {
  readonly surface: ArtSurface;
  readonly moving: boolean;
  /** The art the vellum lies behind, small: a copy of the still, cut out where it was on paper. */
  readonly art: Blob;
  /** Where a card loads the cut-out copy; null for art that was not on paper. */
  readonly cutOutUrl: string | null;
}

/** The copy is as large as a card's whole art (`TOKEN_CARD_PREVIEW`) and a little more: quick vellums are painted from it. */
const ART_SIDE = 512;
/** Readings kept: each holds a still and perhaps a cut-out of a few dozen kilobytes. */
const KEPT = 400;

const readings = new Map<string, Promise<ArtReading>>();
const known = new Map<string, ArtReading>();

function forget(key: string): void {
  readings.delete(key);
  const reading = known.get(key);
  known.delete(key);
  if (reading?.cutOutUrl) URL.revokeObjectURL(reading.cutOutUrl);
}

/** How `source` shows vellum, read once in the image workers and kept for the next panel or card that asks. */
export function readArt(source: ArtSource): Promise<ArtReading> {
  const kept = readings.get(source.key);
  if (kept) {
    // Most recently asked last, so the oldest goes first.
    readings.delete(source.key);
    readings.set(source.key, kept);
    return kept;
  }
  // Named before it is made: a reading that comes back after it was forgotten is kept by nobody.
  let reading!: Promise<ArtReading>;
  reading = (async (): Promise<ArtReading> => {
    const { still, moving } = await source.load();
    const { surface, copy } = await readArtSurface(still, ART_SIDE, { background: true });
    const read: ArtReading = { surface, moving, art: copy, cutOutUrl: surface === 'paper' ? URL.createObjectURL(copy) : null };
    if (readings.get(source.key) === reading) known.set(source.key, read);
    else if (read.cutOutUrl) URL.revokeObjectURL(read.cutOutUrl);
    return read;
  })();
  readings.set(source.key, reading);
  reading.catch(() => { if (readings.get(source.key) === reading) readings.delete(source.key); });
  while (readings.size > KEPT) forget(readings.keys().next().value!);
  return reading;
}

/** The reading of `key` where it is done already, for what renders without waiting. */
export const readingOf = (key: string): ArtReading | undefined => known.get(key);

/** The readings of `sources` as they come in (undefined until each is read, and where one cannot be). */
export function useArtReadings(sources: readonly ArtSource[]): readonly (ArtReading | undefined)[] {
  const keys = sources.map((source) => source.key).join('\n');
  const [, setDone] = useState(0);
  useEffect(() => {
    let current = true;
    for (const source of sources) {
      if (known.has(source.key)) continue;
      readArt(source).then(() => { if (current) setDone((done) => done + 1); }, (error: unknown) => {
        console.warn('[Vellum] Could not read what the art shows through:', source.key, error);
      });
    }
    return () => { current = false; };
    // `keys` stands for the sources: they are made anew at every render.
  }, [keys]);
  return sources.map((source) => known.get(source.key));
}
