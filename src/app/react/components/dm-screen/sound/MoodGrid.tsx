import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { App } from 'obsidian';
import { ChevronLeft, Image as ImageIcon, Plus } from 'lucide-react';
import { t } from '../../../../i18n';
import InputModal from '../../../../packages/components/primitives/InputModal';
import type { Mood } from '../../../../sound/soundTypes';
import { moodProblems } from '../../../../soundDirector/moodReadiness';
import type { SoundDirector } from '../../../../soundDirector/SoundDirector';
import { MoodFolderStore } from '../../../../soundLibrary/MoodFolderStore';
import { moodFolderCoverSrc, NO_FOLDER_LOOK } from '../../../../soundLibrary/moodFolderMeta';
import { cleanFolder, folderKey, groupMoodsByFolder, MOOD_FOLDER_MAX, moodNumbers } from '../../../../soundLibrary/moodFolders';
import { MoodStore } from '../../../../soundLibrary/MoodStore';
import { orderForMove } from '../../../../soundLibrary/moodOrdering';
import { SoundLibrary } from '../../../../soundLibrary/SoundLibrary';
import { SoundRecordStore } from '../../../../soundLibrary/SoundRecordStore';
import { MENU_SEPARATOR } from '../../context-menu/AtlasContextMenu';
import { useContextMenu, type ContextMenuEntry } from '../../../root/ContextMenuContext';
import { useLibraryVersion, useSoundingKey } from './library/useLibrary';
import { relinkSound } from './library/relinkSound';
import { useOptionalAtlasStore } from '../../../ViewStoreContext';
import { useStableCallback } from '../../../hooks/useStableCallback';
import { MoodCard } from './MoodCard';
import { MoodEditPopover } from './MoodEditPopover';
import { MoodFolderEditPopover } from './MoodFolderEditPopover';
import { MoodFolderOverview, type MoodFolderCardModel } from './MoodFolderOverview';
import { MoodGroupGrid } from './MoodGroupGrid';
import { IconAction } from './IconAction';
import { moodForPlayers } from './PlayersRow';
import { useKeptValues } from './keptValues';
import { firstTrackName, moodMix, NO_PROBLEMS, confirmDelete, relinkEntries, samePlayers, sameProblems, withLink } from './moodGridHelpers';
import { moodsMatching } from './moodSearch';
import { holdWord, useSoundHold } from './soundHold';
import { useMoodScenes } from './useMoodScenes';
import { useMoodFolderLooks, useSoundValue } from './useSound';
import { SOUND_KEYS } from './useSoundKeys';

interface MoodGridProps {
  app: App;
  director: SoundDirector;
  moods: readonly Mood[];
  /** The library's search, trimmed: while it holds text, only the folders or moods it finds are shown. */
  search: string;
  /** The folder whose moods are open; null shows the folder cards. */
  openFolder: string | null;
  onOpenFolder: (key: string | null) => void;
  onNewMood: () => void;
}

interface ActiveFolder {
  key: string;
  name: string | null;
  moods: readonly Mood[];
}

/** The folder cards and the one open folder's moods, each numbered by the keys that press it. */
export function MoodGrid({ app, director, moods, search, openFolder, onOpenFolder, onNewMood }: MoodGridProps): React.JSX.Element {
  const store = MoodStore.forApp(app);
  const folderStore = MoodFolderStore.forApp(app);
  const folderLooks = useMoodFolderLooks(app);
  const menu = useContextMenu();
  // A scene's links are the map's: in the page's own tab there is none to link to.
  const hasScene = useOptionalAtlasStore((state) => state.mapPath !== null, false);
  const sceneSound = useOptionalAtlasStore((state) => state.sound, null);
  const scenePath = useOptionalAtlasStore((state) => state.mapPath, null);
  const sceneImages = useMoodScenes(app, { path: scenePath, sound: sceneSound });
  const setSceneSound = useOptionalAtlasStore((state) => state.setSceneSound, null);
  const [editing, setEditing] = useState<{ mood: Mood; tile: HTMLElement } | null>(null);
  const [editingFolder, setEditingFolder] = useState<{ key: string; name: string; anchor: HTMLElement } | null>(null);
  const [folderTarget, setFolderTarget] = useState<Mood | null>(null);
  const activeId = useSoundValue(director, (snapshot) => snapshot.mix.mood?.id ?? null);
  const shelfRevision = useSoundValue(director, (snapshot) => snapshot.shelfRevision);
  const playersRevision = useSoundValue(director, (snapshot) => snapshot.playersRevision);
  const hold = useSoundHold(director);
  const ambiencePlays = useSoundValue(director, ({ mix }) => mix.table.layers.length > 0);
  // Paused music under ambience that plays on: the tile says which part is held.
  const stateWord = hold === 'paused' && ambiencePlays ? t('audio.musicPaused') : holdWord(hold);
  // The playing tile names what plays now, which a track pressed in the library may have replaced.
  const soundingKey = useSoundingKey(director);
  const soundingName = soundingKey === null ? null : (director.shelf.recordOfKey(soundingKey)?.name ?? null);

  const closeEditor = useCallback((): void => setEditing(null), []);
  const closeFolderEditor = useCallback((): void => setEditingFolder(null), []);
  const canMove = useCallback((mood: Mood) => !store.isReadOnly(mood.id), [store]);
  // A search shows a part of the moods, where a drop's place would not be the place in the whole order.
  const canDrag = useCallback((mood: Mood) => search === '' && canMove(mood), [canMove, search]);
  const pressMood = useCallback((mood: Mood): void => { director.press(mood); }, [director]);
  const groups = useMemo(() => groupMoodsByFolder(moods), [moods]);
  const numbers = useMemo(() => moodNumbers(groups), [groups]);
  const activeFolder = useMemo<ActiveFolder | null>(() => {
    if (!groups.folded || openFolder === null) return null;
    if (openFolder === '') return groups.loose.length > 0 ? { key: '', name: null, moods: groups.loose } : null;
    const folder = groups.folders.find((one) => one.key === openFolder);
    return folder ? { key: folder.key, name: folder.name, moods: folder.moods } : null;
  }, [groups, openFolder]);
  const overview = groups.folded && activeFolder === null;
  const activeMoods = overview ? [] : activeFolder !== null ? activeFolder.moods : moods;
  const moveInGroup = useStableCallback((groupMoods: readonly Mood[], mood: Mood, index: number): void => {
    const order = orderForMove(groupMoods, mood.id, index);
    if (order !== null) store.saveMood({ ...mood, order });
  });

  // One function for the life of the grid: every tile is memoised on it, and the menu reads what holds when it opens.
  const openMenu = useStableCallback((mood: Mood, anchor: HTMLElement): void => {
    const box = anchor.getBoundingClientRect();
    const readOnly = store.isReadOnly(mood.id);
    const key = mood.folder === undefined ? '' : folderKey(mood.folder);
    const inFolder = key === '' ? groups.loose : (groups.folders.find((folder) => folder.key === key)?.moods ?? [mood]);
    const at = inFolder.findIndex((one) => one.id === mood.id);
    const folderMenu: ContextMenuEntry = {
      type: 'submenu',
      label: t('audio.mood.folder'),
      icon: 'folder',
      children: [
        { type: 'item', label: t('audio.mood.folder.none'), checked: key === '', disabled: readOnly, onClick: () => { store.setMoodFolder(mood.id, null); } },
        ...groups.folders.map((folder): ContextMenuEntry => ({
          type: 'item', label: folder.name, checked: key === folder.key, disabled: readOnly,
          onClick: () => { store.setMoodFolder(mood.id, folder.name); },
        })),
        ...(groups.folders.length > 0 ? [MENU_SEPARATOR] : []),
        { type: 'item', label: t('audio.mood.folder.new'), icon: 'folder-plus', disabled: readOnly, onClick: () => setFolderTarget(mood) },
      ],
    };
    menu.open([
      { type: 'item', label: t('audio.mood.edit'), disabled: readOnly, ...(readOnly && { description: t('audio.mood.readOnly') }), onClick: () => setEditing({ mood, tile: anchor.closest<HTMLElement>('.atlas-sound-mood') ?? anchor }) },
      { type: 'item', label: t('audio.mood.duplicate'), onClick: () => store.createMood({ ...moodMix(mood), name: t('audio.mood.copyName', { name: mood.name }) }) },
      // Earlier and later within its folder without a drag, as Alt with the arrows does on a tile.
      { type: 'item', label: t('audio.mood.moveEarlier'), detail: SOUND_KEYS.moodEarlier, disabled: !canMove(mood) || at <= 0, onClick: () => moveInGroup(inFolder, mood, at - 1) },
      { type: 'item', label: t('audio.mood.moveLater'), detail: SOUND_KEYS.moodLater, disabled: !canMove(mood) || at < 0 || at >= inFolder.length - 1, onClick: () => moveInGroup(inFolder, mood, at + 1) },
      folderMenu,
      { type: 'item', label: t('audio.mood.linkScene'), checked: sceneSound?.mood === mood.id, disabled: !hasScene, onClick: () => setSceneSound?.(withLink(sceneSound, 'mood', mood.id)) },
      { type: 'item', label: t('audio.mood.linkCombat'), checked: sceneSound?.combatMood === mood.id, disabled: !hasScene, onClick: () => setSceneSound?.(withLink(sceneSound, 'combatMood', mood.id)) },
      ...relinkEntries(problems.get(mood.id) ?? NO_PROBLEMS, (record) => relinkSound(app, SoundLibrary.forApp(app), SoundRecordStore.forApp(app), record)),
      { type: 'item', label: t('audio.mood.delete'), destructive: true, disabled: readOnly, onClick: () => void confirmDelete(store, mood) },
    ], { x: box.left, y: box.bottom }, { returnFocus: anchor, label: t('audio.moodMenu', { name: mood.name }) });
  });

  const openFolderMenu = useStableCallback((key: string, name: string, anchor: HTMLElement): void => {
    const box = anchor.getBoundingClientRect();
    const tile = anchor.closest<HTMLElement>('.atlas-sound-mood') ?? anchor;
    menu.open([
      { type: 'item', label: t('audio.mood.folder.edit'), icon: 'image', onClick: () => setEditingFolder({ key, name, anchor: tile }) },
    ], { x: box.left, y: box.bottom }, { returnFocus: anchor, label: t('audio.moodMenu', { name }) });
  });

  // Copies a mood names are made before anyone presses it.
  useEffect(() => {
    director.shelf.request(moods.flatMap((mood) => director.shelf.recordsOf(mood)));
  }, [director, moods, shelfRevision]);

  // A file gone from disk changes the library, not the shelf: both are read again for it.
  const libraryVersion = useLibraryVersion(SoundLibrary.forApp(app));
  const problems = useKeptValues(useMemo(() => new Map(moods.map((mood) => [mood.id, moodProblems(mood, director.shelf)])), [director, moods, shelfRevision, libraryVersion]), sameProblems);
  const forPlayers = useKeptValues(useMemo(() => new Map(moods.map((mood) => [mood.id, moodForPlayers(mood, director)])), [director, moods, shelfRevision, playersRevision]), samePlayers);
  const musicNames = useMemo(() => new Map(moods.map((mood) => [mood.id, firstTrackName(mood, director)])), [director, moods, shelfRevision]);
  const activeAt = activeMoods.findIndex((mood) => mood.id === activeId);
  const nextId = activeMoods.length > 1 ? activeMoods[(activeAt + 1) % activeMoods.length]?.id : undefined;
  const found = useMemo(() => (search === '' ? null : new Set(moodsMatching(activeMoods, search, director).map((mood) => mood.id))), [director, activeMoods, search, shelfRevision]);
  const shownMoods = useMemo(() => (found === null ? activeMoods : activeMoods.filter((mood) => found.has(mood.id))), [activeMoods, found]);
  const folderCards = useMemo((): readonly MoodFolderCardModel[] => {
    if (!overview) return [];
    const query = search.toLocaleLowerCase();
    const cards: MoodFolderCardModel[] = [];
    for (const folder of groups.folders) {
      if (search !== '' && !folder.name.toLocaleLowerCase().includes(query) && moodsMatching(folder.moods, search, director).length === 0) continue;
      cards.push({ key: folder.key, name: folder.name, count: folder.moods.length });
    }
    if (groups.loose.length > 0) {
      const name = t('audio.mood.folder.none');
      if (search === '' || name.toLocaleLowerCase().includes(query) || moodsMatching(groups.loose, search, director).length > 0) {
        cards.push({ key: '', name, count: groups.loose.length });
      }
    }
    return cards;
  }, [overview, groups, search, director, shelfRevision]);

  return (
    <>
    {/* A heading for the region, with what adds to it: no half tile peeking under the fold. */}
    <div className="atlas-sound-moods__head">
      <h2 className="atlas-sound-section">{t('audio.mood.title')}</h2>
      <button type="button" className="atlas-sound-button atlas-sound-button--quiet" onClick={onNewMood}>
        <Plus aria-hidden="true" />
        {t('audio.mood.new')}
      </button>
    </div>
    {overview && (
      folderCards.length === 0
        ? <p className="atlas-sound-moods__none">{t('audio.mood.noneFound')}</p>
        : (
          <MoodFolderOverview
            folders={folderCards}
            looks={folderLooks}
            coverSrc={(cover) => moodFolderCoverSrc(app, cover)}
            onOpen={(key) => onOpenFolder(key)}
            onMenu={openFolderMenu}
          />
        )
    )}
    {!overview && activeFolder !== null && (
      <div className="atlas-sound-moods__folder-open">
        <button type="button" className="atlas-sound-moods__back" onClick={() => onOpenFolder(null)}>
          <ChevronLeft aria-hidden="true" />
          {t('audio.mood.folder.back')}
        </button>
        <span className="atlas-sound-moods__open-name">{activeFolder.name ?? t('audio.mood.folder.none')}</span>
        <span className="atlas-sound-moods__folder-count">{activeFolder.moods.length}</span>
        <IconAction
          label={t('audio.mood.folder.edit')}
          icon={ImageIcon}
          className="atlas-sound-moods__folder-edit"
          side="bottom"
          onClick={(event) => setEditingFolder({ key: activeFolder.key, name: activeFolder.name ?? t('audio.mood.folder.none'), anchor: event.currentTarget })}
        />
      </div>
    )}
    {!overview && shownMoods.length === 0 && <p className="atlas-sound-moods__none">{t('audio.mood.noneFound')}</p>}
    {!overview && shownMoods.length > 0 && (
      <MoodGroupGrid
        moods={shownMoods}
        canDrag={canDrag}
        onMove={moveInGroup}
        onPress={pressMood}
        renderCard={(mood, dragging, start, press) => (
          <MoodCard
            mood={mood}
            number={numbers.get(mood.id) ?? 0}
            playing={mood.id === activeId}
            stateWord={stateWord}
            still={hold !== null}
            musicName={(mood.id === activeId ? soundingName : null) ?? musicNames.get(mood.id) ?? null}
            next={mood.id === nextId}
            dragging={dragging}
            problems={problems.get(mood.id) ?? NO_PROBLEMS}
            linked={sceneSound?.mood === mood.id}
            linkedInFight={sceneSound?.combatMood === mood.id}
            sceneImage={sceneImages.get(mood.id) ?? null}
            players={forPlayers.get(mood.id) ?? null}
            onPress={press}
            onMenu={openMenu}
            onDragStart={start}
          />
        )}
      />
    )}
    {editing && <MoodEditPopover mood={editing.mood} anchor={editing.tile} onClose={closeEditor} onSave={(changed) => {
      store.saveMood(changed);
      // The mood that plays takes its new space at once, as pressing it again would.
      if (changed.id === activeId && changed.room) director.desk.setRoom(changed.room);
    }} />}
    {editingFolder && <MoodFolderEditPopover
      app={app}
      folderName={editingFolder.name}
      look={folderLooks[editingFolder.key] ?? NO_FOLDER_LOOK}
      anchor={editingFolder.anchor}
      onClose={closeFolderEditor}
      onSave={(look) => { folderStore.saveLook(editingFolder.key, look); }}
    />}
    <InputModal
      isOpen={folderTarget !== null}
      onClose={() => setFolderTarget(null)}
      title={t('audio.mood.folder.newTitle')}
      label={t('audio.mood.folder.name')}
      confirmLabel={t('audio.mood.folder.create')}
      validation={(value) => (value.trim().length > MOOD_FOLDER_MAX ? t('audio.mood.folder.tooLong', { count: MOOD_FOLDER_MAX }) : null)}
      onConfirm={(value) => {
        if (folderTarget !== null) store.setMoodFolder(folderTarget.id, cleanFolder(value));
        setFolderTarget(null);
      }}
    />
    </>
  );
}
