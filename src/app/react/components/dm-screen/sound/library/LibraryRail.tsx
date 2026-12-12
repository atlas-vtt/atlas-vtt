import React, { memo, useState } from 'react';
import { MoreHorizontal } from 'lucide-react';
import { t } from '../../../../../i18n';
import type { SoundKind } from '../../../../../sound/soundTypes';
import type { SoundDirector } from '../../../../../soundDirector/SoundDirector';
import { carriesSounds, readSoundDrag } from '../../../../../soundLibrary/soundDrag';
import { mayCarryAudio } from '../../../../../soundLibrary/soundFiles';
import type { SoundLibrary } from '../../../../../soundLibrary/SoundLibrary';
import { isLinked, type SoundRootState } from '../../../../../soundLibrary/SoundRoots';
import { Skeleton, SkeletonGroup, skeletonTextWidth } from '../../../../../packages/components/primitives/Skeleton';
import { useLoadingReveal } from '../../../../../packages/components/primitives/useLoadingReveal';
import { useStagedList } from '../useStagedList';
import { cn } from '../../../../../../utils/cn';
import { CutTooltip } from '../CutTooltip';
import { ConvertingLine } from './ConvertingLine';
import { DownloadsButton } from './DownloadsButton';
import { MusicPacksButton, StarterPackButton } from './PackOffers';
import { useContextMenu } from '../../../../root/ContextMenuContext';
import { useDownloadManager } from './useDownloads';
import { AmbienceGlyph, MusicGlyph, TagGlyph, UntaggedGlyph } from './libraryGlyphs';
import { rootMenu } from './rootMenu';
import type { RootShelf } from './rowModel';
import { tagRowMenu } from './tagMenus';
import type { LibraryActions } from './useLibraryActions';
import type { MusicPacksControl } from './useMusicPacksPanel';

interface RailProps {
  library: SoundLibrary;
  director: SoundDirector;
  actions: LibraryActions;
  shelves: Readonly<Record<SoundKind, RootShelf>>;
  /** The root shown; none while a search spans every root. */
  kind: SoundKind | null;
  /** The keys of the tags selected in it. */
  selected: ReadonlySet<string>;
  /** Whether it is narrowed to its tracks without a tag instead. */
  untagged: boolean;
  onRoot: (kind: SoundKind) => void;
  onTag: (kind: SoundKind, tag: string) => void;
  onUntagged: (kind: SoundKind) => void;
  /** The starter music's panel, which stands at the music root's row once the offer that opened it has left. */
  packs: MusicPacksControl;
}

/** What the rail says of where a root lies. */
/** What stands in the way of a root on this device; where it lies is the root menu's Change folder alone (owner, 2026-11-03). */
function problemOf(root: SoundRootState, library: SoundLibrary): string | null {
  if (root.status === 'not-linked-here') return t('audio.library.notLinkedHere');
  if (root.status === 'external' && library.locationOf(root.kind) === null) return t('audio.library.unreachable');
  return null;
}

function useDropTarget(takes: (transfer: DataTransfer) => boolean, take: (transfer: DataTransfer) => void): { isTarget: boolean; props: Pick<React.HTMLAttributes<HTMLElement>, 'onDragOver' | 'onDragLeave' | 'onDrop'> } {
  const [isTarget, setTarget] = useState(false);
  return {
    isTarget,
    props: {
      onDragOver: (event) => {
        if (!takes(event.dataTransfer)) return;
        event.preventDefault();
        setTarget(true);
      },
      onDragLeave: () => setTarget(false),
      onDrop: (event) => {
        setTarget(false);
        if (!takes(event.dataTransfer)) return;
        event.preventDefault();
        event.stopPropagation();
        take(event.dataTransfer);
      },
    },
  };
}

interface RailTagProps {
  actions: LibraryActions;
  kind: SoundKind;
  name: string;
  count: number;
  selected: boolean;
  onTag: (kind: SoundKind, tag: string) => void;
}

/** A tag of a root: a press narrows the list to it, rows dropped on it get it. */
const RailTag = memo(function RailTag({ actions, kind, name, count, selected, onTag }: RailTagProps): React.JSX.Element {
  const menu = useContextMenu();
  const drop = useDropTarget(carriesSounds, (transfer) => {
    const drag = readSoundDrag(transfer);
    if (drag) actions.tag(drag.files, name);
  });
  const openMenu = (at: { x: number; y: number }, returnFocus: HTMLElement | null): void => {
    menu.open(tagRowMenu(actions, name, kind, count), at, { returnFocus, label: t('audio.library.tagMenu', { name }) });
  };
  return (
    <div
      className="atlas-sound-lib__tag-line"
      onContextMenu={(event) => {
        event.preventDefault();
        openMenu({ x: event.clientX, y: event.clientY }, event.currentTarget.querySelector('button'));
      }}
    >
      <button
        type="button"
        className={cn('atlas-sound-lib__tag', selected && 'atlas-sound-lib__tag--selected', drop.isTarget && 'atlas-sound-lib__tag--target')}
        aria-pressed={selected}
        onClick={() => onTag(kind, name)}
        onKeyDown={(event) => {
          if (event.key !== 'ContextMenu' && !(event.key === 'F10' && event.shiftKey)) return;
          event.preventDefault();
          const box = event.currentTarget.getBoundingClientRect();
          openMenu({ x: box.left + 40, y: box.bottom }, event.currentTarget);
        }}
        {...drop.props}
      >
        <TagGlyph />
        {/* Two albums may start alike ("Night of th…"): a name its row cuts shows whole on hover. */}
        <CutTooltip><span>{name}</span></CutTooltip>
        <small>{count}</small>
      </button>
      <button
        type="button"
        tabIndex={-1}
        data-focus-skip
        className="atlas-sound-lib__more"
        aria-label={t('audio.library.tagMenu', { name })}
        onClick={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          openMenu({ x: box.left, y: box.bottom }, event.currentTarget);
        }}
      >
        <MoreHorizontal aria-hidden="true" />
      </button>
    </div>
  );
});

/**
 * The tracks of a root no tag is on, first under its name: a press narrows the list to them, so what was just brought
 * in is found and sorted. It is no tag: it has no menu and takes no drop, and is there only while such a track is.
 */
function RailUntagged({ count, selected, onPress }: { count: number; selected: boolean; onPress: () => void }): React.JSX.Element {
  return (
    <button type="button" className={cn('atlas-sound-lib__untagged', selected && 'atlas-sound-lib__untagged--selected')} aria-pressed={selected} onClick={onPress}>
      <UntaggedGlyph />
      <span>{t('audio.library.untagged')}</span>
      <small>{count}</small>
    </button>
  );
}

/** Tags mounted at once: more than a rail shows; the rest follow in a transition (`useStagedList`). */
const FIRST_TAGS = 40;

/** Lines of skeleton tags under those found so far: more where none was found yet. */
const WAITING_TAGS = { none: 5, some: 2 } as const;

/**
 * While a root's first walk runs, the tags still to come stand as skeleton lines in the tags' own shape, so the rail
 * does not look finished and then grow. A walk that ends within the skeleton's delay never shows them.
 */
function RailTagsWaiting({ library, kind, found }: { library: SoundLibrary; kind: SoundKind; found: number }): React.JSX.Element | null {
  const walking = library.locationOf(kind) !== null && !library.isWalked(kind);
  const shown = useLoadingReveal(walking);
  // The tags themselves take over once the walk is done: lines below them would only say more is coming.
  if (!shown || !walking) return null;
  const lines = found === 0 ? WAITING_TAGS.none : WAITING_TAGS.some;
  return (
    <SkeletonGroup label={t('audio.library.loadingTags')} className="atlas-sound-lib__tags-waiting">
      {Array.from({ length: lines }, (_, index) => (
        <div key={index} className="atlas-sound-lib__tag-line">
          <div className="atlas-sound-lib__tag">
            <Skeleton className="atlas-sound-lib__glyph" />
            <span><Skeleton shape="text" width={skeletonTextWidth(index + found, 80)} /></span>
            <small><Skeleton shape="text" width={14} /></small>
          </div>
        </div>
      ))}
    </SkeletonGroup>
  );
}

function RailRoot({ library, actions, shelves, kind, selected, untagged, shown, onRoot, onTag, onUntagged, packs }: Omit<RailProps, 'kind' | 'director'> & { kind: SoundKind; shown: boolean }): React.JSX.Element {
  const root = library.rootOf(kind);
  const menu = useContextMenu();
  const downloads = useDownloadManager();
  const linked = isLinked(root);
  const label = t(kind === 'music' ? 'audio.music' : 'audio.ambience');
  // What the library lists (a kept original hidden behind its copy is not), once the root's own folder was read.
  const count = linked && library.countOf(kind, '') !== null ? shelves[kind].rows.length : null;
  const drop = useDropTarget(mayCarryAudio, (transfer) => {
    if (transfer.files.length > 0) actions.importInto([...transfer.files], kind);
  });
  const onlyUntagged = shown && untagged;
  const whole = shown && selected.size === 0 && !untagged;
  const tags = useStagedList(shelves[kind].tags, FIRST_TAGS);
  const problem = problemOf(root, library);

  return (
    <section className="atlas-sound-lib__root-block" aria-label={label}>
      <div ref={kind === 'music' ? packs.rootRef : undefined} className={cn('atlas-sound-lib__root', whole && 'atlas-sound-lib__root--selected', drop.isTarget && 'atlas-sound-lib__root--target')}>
        <button type="button" className="atlas-sound-lib__root-name" aria-current={whole ? 'true' : undefined} onClick={() => onRoot(kind)} {...drop.props}>
          {kind === 'music' ? <MusicGlyph /> : <AmbienceGlyph />}
          <span>{label}</span>
        </button>
        {count !== null && <small>{count}</small>}
        {root.status !== 'unlinked' && (
          <button
            type="button"
            className="atlas-sound-lib__more"
            aria-label={t('audio.library.rootMenu', { name: label })}
            onClick={(event) => {
              const more = event.currentTarget;
              const box = more.getBoundingClientRect();
              const win = more.ownerDocument.defaultView ?? window;
              menu.open(rootMenu(library, actions, kind, win, downloads, () => packs.show(more)), { x: box.left, y: box.bottom }, { returnFocus: more, label: t('audio.library.rootMenu', { name: label }) });
            }}
          >
            <MoreHorizontal aria-hidden="true" />
          </button>
        )}
      </div>
      {problem !== null && <div className="atlas-sound-lib__where">{problem}</div>}
      {!linked && (
        <button type="button" className="atlas-sound-lib__link" onClick={(event) => actions.link(kind, event.currentTarget.ownerDocument.defaultView ?? window)}>{t('audio.library.linkFolder')}</button>
      )}
      {shelves[kind].untagged > 0 && <RailUntagged count={shelves[kind].untagged} selected={onlyUntagged} onPress={() => onUntagged(kind)} />}
      {tags.map((tag) => (
        <RailTag key={tag.key} actions={actions} kind={kind} name={tag.name} count={tag.count} selected={shown && selected.has(tag.key)} onTag={onTag} />
      ))}
      <RailTagsWaiting library={library} kind={kind} found={shelves[kind].tags.length} />
      {kind === 'music' && <MusicPacksButton library={library} className="atlas-sound-lib__link" packs={packs} />}
      {kind === 'ambience' && <StarterPackButton library={library} actions={actions} className="atlas-sound-lib__link" />}
    </section>
  );
}

/** Each root with its count and where it lies, and the tags of its tracks; under them, the downloads and how far converting has come. */
export function LibraryRail({ kind, director, ...props }: RailProps): React.JSX.Element {
  return (
    <nav className="atlas-sound-lib__rail" aria-label={t('audio.library.rail')}>
      <RailRoot {...props} kind="music" shown={kind === 'music'} />
      <RailRoot {...props} kind="ambience" shown={kind === 'ambience'} />
      {/* Downloads and conversion share the foot; it is empty (and takes no room) while neither has anything to say. */}
      <div className="atlas-sound-lib__foot">
        <DownloadsButton />
        <ConvertingLine director={director} />
      </div>
    </nav>
  );
}
