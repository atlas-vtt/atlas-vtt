import { t } from '../../i18n';
import type { Size } from '../../imageProcessing/imageJob';
import type { ShownLook } from '../../tokenLooks/shownLook';
import type { ArtReading, ArtSource } from './artReadings';
import { vellumShowsBehind } from './vellumShows';

/** One token's art as vellum reads it, and the look it shows that art in, laid out for art of a size. */
export interface VellumArtToken {
  /** Null for a token without art to read. */
  readonly source: ArtSource | null;
  readonly shown: (art: Size) => ShownLook;
}

/** The tokens' art as vellum reads it, and whether art on paper can be cut out of it here (only where the art may change). */
export interface VellumArt {
  readonly tokens: readonly VellumArtToken[];
  readonly cutsPaper: boolean;
  /** There are more tokens than these, whose art is not read (yet): what these cannot show, another may. */
  readonly partial?: boolean;
}

/**
 * Why none of the tokens can show a vellum chosen for it (`vellumShowsBehind`), once all their art is read; null while
 * one can, or may. Art that cannot be read shows none.
 */
export function noVellumOf(readings: readonly (ArtReading | null | undefined)[], art: VellumArt | undefined): string | null {
  if (art?.partial) return null;
  if (!art || art.tokens.length === 0) return t('ringPanel.noVellum.opaque');
  if (readings.some((reading) => reading === undefined)) return null;
  const shows = art.tokens.some((token, index) => {
    const reading = readings[index];
    return reading ? vellumShowsBehind(reading.masks, token.shown(reading.masks.size), { auto: false, cut: art.cutsPaper && reading.surface === 'paper' }) : false;
  });
  if (shows) return null;
  return art.cutsPaper ? t('ringPanel.noVellum.fills') : t('ringPanel.noVellum.opaque');
}
