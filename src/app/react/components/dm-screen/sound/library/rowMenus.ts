import { t } from '../../../../../i18n';
import { clampTrim, MAX_TRIM_DB } from '../../../../../sound/codec/soundInfo';
import type { SoundKind } from '../../../../../sound/soundTypes';
import type { LibraryEntry } from '../../../../../soundLibrary/libraryOperations';
import type { LibraryFile } from '../../../../../soundLibrary/SoundLibrary';
import type { StoredSound } from '../../../../../soundLibrary/soundRecords';
import type { RootTag } from '../../../../../soundLibrary/soundTags';
import { MENU_SEPARATOR, type ContextMenuEntry } from '../../../context-menu/AtlasContextMenu';
import type { LibraryActions } from './useLibraryActions';
import { filesOfRows, type LibraryRow } from './rowModel';
import { tagsSubmenu } from './tagMenus';
import { loopText } from '../../../../../soundLibrary/loopPoints';

const signed = (db: number): string => (db > 0 ? `+${db}` : String(db));

export interface RowMenuContext {
  actions: LibraryActions;
  /** The rows the menu acts on: the selection if the row is in it, else the row alone. */
  rows: readonly LibraryRow[];
  entries: readonly LibraryEntry[];
  /** The record of the row the menu opened from, whose values it shows. */
  sound: StoredSound | null;
  /** The tags of the row's root, as they stood when the menu opened: one that loses its last track stays there to be pressed again. */
  rootTags: readonly RootTag[];
  /** The other root, where it is linked. */
  moveTo: SoundKind | null;
  beginRename: (row: LibraryRow) => void;
}

/**
 * Loudness, set for every file the menu acts on and shown as the record of the row it opened from stands: the submenu
 * stays open and reads the record again after each press. Rights to a file are the GM's to know (owner, 2026-11-03).
 */
function loudnessSubmenu(actions: LibraryActions, file: LibraryFile, files: readonly LibraryFile[]): ContextMenuEntry {
  const setTrim = (db: number): void => actions.edit(files, { trimDb: db === 0 ? undefined : clampTrim(db) });
  const children = (): ContextMenuEntry[] => {
    const trim = actions.recordOf(file)?.trimDb ?? 0;
    return [{
      type: 'item',
      label: t('audio.trim'),
      keepOpen: true,
      onClick: () => undefined,
      stepper: {
        value: t('audio.trimValue', { value: signed(trim) }),
        label: t('audio.trim'),
        onDecrement: () => setTrim(trim - 1),
        onIncrement: () => setTrim(trim + 1),
        canDecrement: trim > -MAX_TRIM_DB,
      },
    }];
  };
  return { type: 'submenu', label: t('audio.trim'), icon: 'volume-2', children, subscribe: actions.onRecords };
}

/** Music rows go to the Armarium: one as a track, a selection of several as an album. */
function shareEntries(actions: LibraryActions, files: readonly LibraryFile[]): ContextMenuEntry[] {
  if (files.length === 0 || files.some((file) => file.kind !== 'music')) return [];
  const label = files.length === 1 ? t('armariumMusic.shareTrack') : t('armariumMusic.shareAlbum');
  return [MENU_SEPARATOR, { type: 'item', label, icon: 'cloud-upload', onClick: () => actions.share(files) }];
}

/** A row's menu, the same from its ⋯, a right press and Shift+F10. */
export function rowMenu(row: LibraryRow, context: RowMenuContext): ContextMenuEntry[] {
  const { actions, entries, moveTo, rows } = context;
  if (row.type === 'waiting') {
    return [
      { type: 'item', label: t('audio.library.relink'), icon: 'file-search', disabled: !actions.mayRelink(row.sound.kind), onClick: () => actions.relink(row.sound) },
      MENU_SEPARATOR,
      { type: 'item', label: t('audio.library.forget'), icon: 'trash-2', destructive: true, onClick: () => actions.forget(row.sound) },
    ];
  }
  const files = filesOfRows(rows);
  return [
    { type: 'item', label: t('audio.library.preview'), icon: 'headphones', onClick: () => actions.preview(row.file) },
    MENU_SEPARATOR,
    { type: 'item', label: t('audio.library.rename'), icon: 'pencil', disabled: entries.length !== 1, onClick: () => context.beginRename(row) },
    ...(moveTo === null ? [] : [{ type: 'item' as const, label: t(moveTo === 'music' ? 'audio.library.moveToMusic' : 'audio.library.moveToAmbience'), icon: 'arrow-right-left', onClick: () => actions.move(entries, moveTo) }]),
    tagsSubmenu(actions, files, context.rootTags),
    loudnessSubmenu(actions, row.file, files),
    { type: 'item', label: t('audio.loopPoints'), icon: 'repeat', disabled: files.length !== 1 || !context.sound, ...(context.sound?.loop && { detail: loopText(context.sound.loop) }), onClick: () => actions.askLoop(row.file, context.sound) },
    { type: 'item', label: t('audio.startAtLoopIn'), checked: context.sound?.startAtLoopIn === true, disabled: !context.sound?.loop, onClick: () => actions.edit(files, { startAtLoopIn: context.sound?.startAtLoopIn ? undefined : true }) },
    ...shareEntries(actions, files),
    MENU_SEPARATOR,
    { type: 'item', label: t('audio.library.moveToTrash'), icon: 'trash-2', destructive: true, onClick: () => actions.remove(entries) },
  ];
}
