import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDownToLine, Check, ChevronDown } from 'lucide-react';
import { t } from '../../../../../i18n';
import { portalHost } from '../../../../../host/portalHost';
import { useDialogEscape } from '../../../../../packages/components/primitives/useDialogEscape';
import { useFocusTrap } from '../../../../../packages/components/primitives/useFocusTrap';
import { LabelTooltip, TooltipProvider } from '../../../../../packages/components/primitives/tooltip';
import type { MusicCollectionId } from '../../../../../soundLibrary/musicPacks';
import type { SoundLibrary } from '../../../../../soundLibrary/SoundLibrary';
import { cn } from '../../../../../../utils/cn';
import { usePlaceAtTile } from '../usePlaceAtTile';
import { musicOffer, packSize, playingTime, type CollectionOffer, type PackOffer } from './musicOffer';
import { activeLabel, megabytes, queueMusicPacks } from './packDownloads';
import { useDownloadJobs, useDownloadManager } from './useDownloads';
import { useLibraryVersion } from './useLibrary';

type Queue = (packs: readonly PackOffer[]) => void;

function Tick(): React.JSX.Element {
  return (
    <span className="atlas-sound-packs__tick" role="img" aria-label={t('audio.library.musicPackThere')}>
      <Check aria-hidden="true" />
    </span>
  );
}

/** A name with the line under it that says what it offers. */
function Named({ name, tagline }: { name: string; tagline: string }): React.JSX.Element {
  return (
    <span className="atlas-sound-packs__stack">
      <span className="atlas-sound-packs__label">{name}</span>
      <span className="atlas-sound-packs__tagline">{tagline}</span>
    </span>
  );
}

function detailOf({ pack, status }: PackOffer): string {
  if (status.kind === 'active') return activeLabel(status.job);
  if (status.kind === 'partial') return t('audio.library.musicPackRest', { have: status.have.tracks, count: pack.tracks });
  return t('audio.library.musicPackDetail', { count: pack.tracks, size: megabytes(pack.bytes) });
}

/** A pack: there (ticked), on its way, partly there, or not yet; a press fetches what is missing of it. */
function PackRow({ offer, queue }: { offer: PackOffer; queue: Queue }): React.JSX.Element {
  const { kind } = offer.status;
  return (
    <li>
      <button type="button" className="atlas-sound-packs__row" disabled={kind === 'there' || kind === 'active'} onClick={() => queue([offer])}>
        <span className="atlas-sound-packs__label">{offer.pack.name}</span>
        <span className="atlas-sound-packs__detail">{detailOf(offer)}</span>
        {kind === 'there' && <Tick />}
      </button>
    </li>
  );
}

function actionOf({ collection, whole }: CollectionOffer): string {
  const composer = collection.credit.name;
  if (whole.complete) return t('audio.library.musicComposerThere', { composer });
  if (whole.queue.length === 0) return t('audio.library.musicComposerComing', { composer });
  return t(whole.rest ? 'audio.library.musicComposerRest' : 'audio.library.musicComposerAll', { composer });
}

/** A composer's packs under a head that folds them away, beside the press that fetches all that is missing of them. */
function ComposerSection({ offer, open, onToggle, queue }: { offer: CollectionOffer; open: boolean; onToggle: () => void; queue: Queue }): React.JSX.Element {
  const listId = useId();
  const { collection, whole } = offer;
  const action = actionOf(offer);
  return (
    <section className="atlas-sound-packs__section" aria-label={collection.credit.name}>
      <div className="atlas-sound-packs__head">
        <button type="button" className="atlas-sound-packs__toggle" aria-expanded={open} aria-controls={listId} onClick={onToggle}>
          <ChevronDown className="atlas-sound-packs__chevron" aria-hidden="true" />
          <Named name={collection.credit.name} tagline={playingTime(whole.counted)} />
        </button>
        <LabelTooltip label={action}>
          <button type="button" className={cn('atlas-sound-packs__get', whole.complete && 'atlas-sound-packs__get--there')} aria-label={action} disabled={whole.queue.length === 0} onClick={() => queue(whole.queue)}>
            <span className="atlas-sound-packs__detail">{packSize(whole.counted)}</span>
            {whole.complete ? <Check aria-hidden="true" /> : <ArrowDownToLine aria-hidden="true" />}
          </button>
        </LabelTooltip>
      </div>
      <ul id={listId} className="atlas-sound-packs__packs" hidden={!open}>
        {offer.packs.map((pack) => <PackRow key={pack.pack.id} offer={pack} queue={queue} />)}
      </ul>
    </section>
  );
}

/**
 * The starter music, in a popover at `anchor` and no taller than the room beside it: every composer's packs at once,
 * then a section per composer with its own press for all of them and a row per pack. Sections open folded out;
 * folding is the moment's choice.
 */
export function MusicPacksPanel({ library, anchor, opener, onClose }: { library: SoundLibrary; anchor: HTMLElement; opener: HTMLElement; onClose: () => void }): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  const sections = useRef<HTMLDivElement>(null);
  const manager = useDownloadManager();
  useDownloadJobs(manager);
  useLibraryVersion(library);
  const [folded, setFolded] = useState<ReadonlySet<MusicCollectionId>>(() => new Set());
  // Back to what opened it, or, where that offer has left since, to the first press where the panel stands.
  const escape = useCallback((): void => {
    onClose();
    const back = opener.isConnected ? opener : anchor.matches('button') ? anchor : anchor.querySelector('button');
    back?.focus({ preventScroll: true });
  }, [anchor, opener, onClose]);
  useDialogEscape(ref, escape);
  useFocusTrap(ref);
  const place = usePlaceAtTile(ref, anchor, onClose, { opener, scroller: sections });
  const placed = place !== null;
  // A hidden popover takes no focus: it is focused once placed, so keys reach its rows wherever it was opened from.
  useEffect(() => {
    if (placed) ref.current?.focus({ preventScroll: true });
  }, [placed]);

  const offer = musicOffer(library, manager);
  // What was pressed is disabled at once, and a disabled button gives its focus to the page: the panel keeps it.
  const queue: Queue = (packs) => {
    queueMusicPacks(manager, library, packs);
    ref.current?.focus({ preventScroll: true });
  };
  const toggle = (id: MusicCollectionId): void => setFolded((was) => {
    const next = new Set(was);
    if (!next.delete(id)) next.add(id);
    return next;
  });
  const { all } = offer;

  return createPortal(
    <div className="atlas-vtt-plugin atlas-sound-popover-layer">
      <TooltipProvider>
        <div
          ref={ref}
          tabIndex={-1}
          className="atlas-sound-popover atlas-sound-packs"
          role="dialog"
          aria-label={t('audio.library.musicPacks')}
          data-side={place?.side}
          style={{ left: place?.left ?? 0, top: place?.top ?? 0, maxHeight: place?.maxHeight ?? undefined, visibility: place ? undefined : 'hidden', '--atlas-sound-caret': `${place?.caret ?? 0}px` } as React.CSSProperties}
        >
          <span className="atlas-sound-popover__caret" aria-hidden="true" />
          <button type="button" className="atlas-sound-packs__row atlas-sound-packs__row--feature" disabled={all.queue.length === 0} onClick={() => queue(all.queue)}>
            <Named name={t(all.rest ? 'audio.library.musicPacksRestAll' : 'audio.library.musicPacksAll')} tagline={playingTime(all.counted)} />
            <span className="atlas-sound-packs__detail">{packSize(all.counted)}</span>
            {all.complete && <Tick />}
          </button>
          <div ref={sections} className="atlas-sound-packs__sections">
            {offer.collections.map((each) => (
              <ComposerSection key={each.collection.id} offer={each} open={!folded.has(each.collection.id)} onToggle={() => toggle(each.collection.id)} queue={queue} />
            ))}
          </div>
        </div>
      </TooltipProvider>
    </div>,
    portalHost(anchor.ownerDocument),
  );
}
