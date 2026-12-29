import { UVTT_ACCEPT } from '../../../../import/uvtt/uvttFileNames';
import { videoAccept } from './creatorKeptArt';
import type { CreatorMode } from './types';

/** The files a creator takes: as its file picker names them, and as the GM reads them. */
export interface CreatorFormats {
  accept: string;
  label: string;
}

/** The formats of a creator of `mode`; one that `takesMapFiles` also takes Universal VTT maps and videos as animated maps. */
export function creatorFormats(mode: CreatorMode, takesMapFiles: boolean): CreatorFormats {
  if (mode === 'token') return { accept: `image/*,${videoAccept('token')}`, label: 'PNG · JPG · WebP · GIF · WebM · MP4' };
  if (takesMapFiles) return { accept: `image/*,${UVTT_ACCEPT},${videoAccept('map')}`, label: 'PNG · JPG · WebP · Universal VTT · WebM · MP4' };
  return { accept: 'image/*', label: 'PNG · JPG · WebP' };
}
