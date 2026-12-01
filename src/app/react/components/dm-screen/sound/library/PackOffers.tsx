import React, { useCallback, useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { t } from '../../../../../i18n';
import { isActive } from '../../../../../downloads/downloadTypes';
import { LabelTooltip } from '../../../../../packages/components/primitives/tooltip';
import { installedMusicPacks, mayInstallMusicPacks, MUSIC_COLLECTIONS } from '../../../../../soundLibrary/musicPacks';
import type { SoundLibrary } from '../../../../../soundLibrary/SoundLibrary';
import { hasStarterPack, mayInstallStarterPack, STARTER_BYTES, STARTER_SOUND_COUNT } from '../../../../../soundLibrary/starterPack';
import { cn } from '../../../../../../utils/cn';
import { CutTooltip } from '../CutTooltip';
import { MusicPacksPanel } from './MusicPacksPanel';
import { activeLabel, AMBIENCE_OFFER, MUSIC_OFFER, queueStarterAmbience, STARTER_JOB } from './packDownloads';
import { useDownloadJob, useDownloadManager, useOfferDismissal } from './useDownloads';
import { useLibraryVersion } from './useLibrary';
import type { LibraryActions } from './useLibraryActions';

/** An offer's words, cut at their end where the rail is too narrow for them, and shown whole on hover then. */
function OfferLabel({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <CutTooltip><span className="atlas-sound-lib__offer-label">{children}</span></CutTooltip>;
}

/** An offer and the × that dismisses it; the root's ⋯ menu still offers the download. */
function Offer({ dismiss, children }: { dismiss: (() => void) | undefined; children: React.ReactNode }): React.JSX.Element {
  const label = t('audio.library.offerHide');
  return (
    <div className="atlas-sound-lib__offer">
      {children}
      {dismiss && (
        <LabelTooltip label={label}>
          <button type="button" className="atlas-sound-lib__offer-hide" aria-label={label} onClick={dismiss}>
            <X aria-hidden="true" />
          </button>
        </LabelTooltip>
      )}
    </div>
  );
}

/** Whether the pack is in the ambience root; null until known. Read again whenever the library changes or a download ends. */
function useStarterPresent(library: SoundLibrary, settled: string): boolean | null {
  const version = useLibraryVersion(library);
  const [present, setPresent] = useState<boolean | null>(null);
  useEffect(() => {
    let current = true;
    hasStarterPack(library).then((found) => {
      if (current) setPresent(found);
    }, () => {
      if (current) setPresent(null);
    });
    return () => {
      current = false;
    };
  }, [library, version, settled]);
  return present;
}

/** Offers the starter ambience until it lies in the ambience folder or the GM dismisses it; while it downloads, says how far it got. */
export function StarterPackButton({ library, actions, className }: { library: SoundLibrary; actions: LibraryActions; className: string }): React.JSX.Element | null {
  const manager = useDownloadManager();
  const job = useDownloadJob(manager, STARTER_JOB);
  const running = job && isActive(job) ? job : null;
  const present = useStarterPresent(library, job?.state ?? 'none');
  const { dismissed, dismiss } = useOfferDismissal(AMBIENCE_OFFER, t('audio.ambience'));
  if (dismissed || (!running && (present !== false || !mayInstallStarterPack(library)))) return null;
  const size = Math.round(STARTER_BYTES / 1_000_000);
  return (
    <Offer dismiss={running ? undefined : dismiss}>
      <button
        type="button"
        className={cn('atlas-sound-lib__starter', className)}
        disabled={running !== null}
        aria-busy={running !== null}
        aria-label={running ? undefined : t('audio.library.starterLabel', { count: STARTER_SOUND_COUNT, size })}
        onClick={() => queueStarterAmbience(manager, library, actions)}
      >
        {running ? <OfferLabel>{activeLabel(running)}</OfferLabel> : <><OfferLabel>{t('audio.library.starter')}</OfferLabel><small>{t('audio.library.starterSize', { size })}</small></>}
      </button>
    </Offer>
  );
}

/** Whether every pack of every collection lies in the music folder; null until the folder has been read whole. */
function allMusicPacksThere(library: SoundLibrary): boolean | null {
  let all = true;
  for (const collection of MUSIC_COLLECTIONS) {
    const installed = installedMusicPacks(library, collection);
    if (installed === null) return null;
    if (installed.size < collection.packs.length) all = false;
  }
  return all;
}

/** Offers the starter music packs until every one of every composer lies in the music folder or the GM dismisses it; a press opens their panel. */
export function MusicPacksButton({ library, className }: { library: SoundLibrary; className: string }): React.JSX.Element | null {
  useLibraryVersion(library);
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const close = useCallback(() => setAnchor(null), []);
  const { dismissed, dismiss } = useOfferDismissal(MUSIC_OFFER, t('audio.music'));
  if (dismissed || allMusicPacksThere(library) !== false || !mayInstallMusicPacks(library)) return null;
  return (
    <Offer dismiss={dismiss}>
      <button
        type="button"
        className={cn('atlas-sound-lib__starter', className)}
        aria-haspopup="dialog"
        aria-expanded={anchor !== null}
        onClick={(event) => {
          const target = event.currentTarget;
          setAnchor((open) => (open ? null : target));
        }}
      >
        <OfferLabel>{t('audio.library.musicPacks')}</OfferLabel>
      </button>
      {anchor && <MusicPacksPanel library={library} anchor={anchor} onClose={close} />}
    </Offer>
  );
}
