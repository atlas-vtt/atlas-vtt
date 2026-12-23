import { t } from '../../i18n';
import type { ArtReading, ArtSource } from './artReadings';

/** The tokens' art as vellum reads it, and whether art on paper can be cut out of it here (only where the art may change). */
export interface VellumArt {
  readonly sources: readonly ArtSource[];
  readonly cutsPaper: boolean;
}

/** Why none of the tokens can show vellum, once all their art is read; null while one can, or may. */
export function noVellumOf(readings: readonly (ArtReading | undefined)[], art: VellumArt | undefined): string | null {
  if (!art || art.sources.length === 0) return t('ringPanel.noVellum.opaque');
  if (readings.some((reading) => reading === undefined)) return null;
  const shows = readings.some((reading) => reading?.surface === 'see-through' || (reading?.surface === 'paper' && art.cutsPaper));
  if (shows) return null;
  return art.cutsPaper ? t('ringPanel.noVellum.fills') : t('ringPanel.noVellum.opaque');
}

