import { useEffect, useState } from 'react';
import { readArtSurface, type ArtSurface, type SurfaceMasks } from '../../imageProcessing/imageProcessing';
import { KeptJobs } from './keptJobs';
import { letGoOfUrl } from './shownUrls';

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
  /** The art's alpha, for what of an opening it leaves clear (`vellumShowsBehind`). */
  readonly masks: SurfaceMasks;
}

/** The copy is as large as a card's whole art (`TOKEN_CARD_PREVIEW`) and a little more: quick vellums are painted from it. */
const ART_SIDE = 512;
/** Readings kept: each holds a still and perhaps a cut-out of a few dozen kilobytes. */
const KEPT = 400;

const readings = new KeptJobs<ArtReading>(KEPT, (reading) => { if (reading.cutOutUrl) letGoOfUrl(reading.cutOutUrl); });

async function read(source: ArtSource, signal: AbortSignal): Promise<ArtReading> {
  const { still, moving } = await source.load();
  signal.throwIfAborted();
  const { surface, copy, masks } = await readArtSurface(still, ART_SIDE, { background: true, signal });
  return { surface, moving, art: copy, masks, cutOutUrl: surface === 'paper' ? URL.createObjectURL(copy) : null };
}

/**
 * How `source` shows vellum, read once in the image workers and kept for the next panel or card that asks. With
 * `wanted`, the reading stops once that and every other asker's signal is aborted (a card that went).
 */
export function readArt(source: ArtSource, wanted?: AbortSignal): Promise<ArtReading> {
  return readings.run(source.key, (signal) => read(source, signal), wanted);
}

/** The reading of `key`: done, null where it could not be read (art that is gone, a web address), undefined while it is read. */
export const readingOf = (key: string): ArtReading | null | undefined => readings.state(key);

/** Every reading let go and every reading stopped: Atlas unloads. */
export const forgetArtReadings = (): void => readings.clear();

/** The readings of `sources` as they come in: undefined until each is read, null where one cannot be. */
export function useArtReadings(sources: readonly (ArtSource | null)[]): readonly (ArtReading | null | undefined)[] {
  const keys = sources.map((source) => source?.key ?? '').join('\n');
  const [, setDone] = useState(0);
  useEffect(() => {
    const wanted = new AbortController();
    for (const source of sources) {
      if (!source || readingOf(source.key) !== undefined) continue;
      readArt(source, wanted.signal).then(() => { if (!wanted.signal.aborted) setDone((done) => done + 1); }, (error: unknown) => {
        if (wanted.signal.aborted) return;
        console.warn('[Vellum] Could not read what the art shows through:', source.key, error);
        setDone((done) => done + 1);
      });
    }
    return () => wanted.abort();
    // `keys` stands for the sources: they are made anew at every render.
  }, [keys]);
  return sources.map((source) => (source ? readingOf(source.key) : null));
}
