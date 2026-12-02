import { t } from '../../../../../i18n';
import type { DownloadManager } from '../../../../../downloads/DownloadManager';
import { isActive, type DownloadJob } from '../../../../../downloads/downloadTypes';
import { explainStockPackError } from '../../../../../services/stockPacks/verifiedFetch';
import { installMusicPacks, mayInstallMusicPacks, type MusicCollection, type MusicPackSummary } from '../../../../../soundLibrary/musicPacks';
import type { SoundLibrary } from '../../../../../soundLibrary/SoundLibrary';
import { installStarterPack, mayInstallStarterPack, STARTER_BYTES, STARTER_FILES, STARTER_FOLDER } from '../../../../../soundLibrary/starterPack';
import type { ContextMenuEntry } from '../../../context-menu/AtlasContextMenu';
import type { LibraryActions } from './useLibraryActions';

/** The Sound page's offers, as the settings name the dismissed ones. Never change an id. */
export const AMBIENCE_OFFER = 'starter-ambience';
export const MUSIC_OFFER = 'starter-music';

/** The starter ambience's job; a music pack's is `music-pack:<collection id>:<pack id>`. */
export const STARTER_JOB = 'starter-ambience';
export const musicJobOf = (collection: Pick<MusicCollection, 'id'>, pack: Pick<MusicPackSummary, 'id'>): string => `music-pack:${collection.id}:${pack.id}`;

export const megabytes = (bytes: number): number => Math.max(1, Math.round(bytes / 1_000_000));

/** How far a job has come, as a whole percent. */
export function percentOf(job: Pick<DownloadJob, 'done' | 'total'>): number {
  return job.total.bytes > 0 ? Math.floor((job.done.bytes / job.total.bytes) * 100) : 0;
}

/** A job still ahead, said in a word or a number: what an offer shows in place of starting it again. */
export function activeLabel(job: DownloadJob): string {
  return job.state === 'queued' ? t('downloads.queued') : t('downloads.percent', { percent: percentOf(job) });
}

export function queueStarterAmbience(manager: DownloadManager, library: SoundLibrary, actions: LibraryActions): void {
  const show = (): void => library.place.show('ambience', [STARTER_FOLDER]);
  manager.enqueue({
    id: STARTER_JOB,
    title: t('audio.library.starterJob'),
    origin: 'starter-ambience',
    estimate: { bytes: STARTER_BYTES, files: STARTER_FILES.length },
    run: (progress) => installStarterPack(library, { progress }),
    onDone: () => {
      // Copies are made at first play otherwise, which keeps a press waiting for seconds.
      actions.prepare('ambience', STARTER_FOLDER);
      show();
    },
    reveal: show,
    explain: explainStockPackError,
  });
}

/** One job per pack, so each lands whole and is shown in the panel on its own. */
export function queueMusicPacks(manager: DownloadManager, library: SoundLibrary, packs: readonly { collection: MusicCollection; pack: MusicPackSummary }[]): void {
  for (const { collection, pack } of packs) {
    manager.enqueue({
      id: musicJobOf(collection, pack),
      title: t('audio.library.musicJob', { pack: pack.name, composer: collection.credit.name }),
      origin: 'music-pack',
      estimate: { bytes: pack.bytes, files: pack.tracks },
      run: async (progress) => {
        await installMusicPacks(library, collection, [pack.id], { progress });
      },
      reveal: () => library.place.show('music', [collection.folder, pack.name]),
      explain: explainStockPackError,
    });
  }
}

/** Whether the ambience root lists a file of the starter pack; a sync read of what the library has walked. */
function starterListed(library: SoundLibrary): boolean {
  const paths = new Set(STARTER_FILES.map((file) => `${STARTER_FOLDER}/${file.name}`));
  return library.filesOf('ambience').some(({ entry }) => paths.has(entry.path));
}

/**
 * The offer in a root's ⋯ menu, so a GM who dismissed it can still download on purpose: a row that opens the music
 * packs' panel, the starter ambience as one row.
 */
export function offerMenuEntries(manager: DownloadManager, library: SoundLibrary, actions: LibraryActions, kind: 'music' | 'ambience', openMusicPacks: () => void): ContextMenuEntry[] {
  if (kind === 'music') {
    if (!mayInstallMusicPacks(library)) return [];
    return [{ type: 'item', label: t('audio.library.musicPacks'), icon: 'download', onClick: openMusicPacks }];
  }
  if (!mayInstallStarterPack(library)) return [];
  const job = manager.job(STARTER_JOB);
  const running = job && isActive(job) ? job : null;
  const listed = starterListed(library);
  return [{
    type: 'item',
    label: t('audio.library.starter'),
    ...(running ? { detail: activeLabel(running) } : listed ? { checked: true } : { detail: t('audio.library.starterSize', { size: megabytes(STARTER_BYTES) }) }),
    disabled: running !== null || listed,
    onClick: () => queueStarterAmbience(manager, library, actions),
  }];
}
