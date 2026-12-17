import { useEffect, useRef, type RefObject } from 'react';
import { type App } from 'obsidian';
import { runUvttGroupImport, type ChooseFloors } from '../../../../import/uvtt/runUvttGroupImport';
import { formatList, tPointer } from '../../../../i18n';
import { isUvttFileName } from '../../../../import/uvtt/uvttFileNames';
import { openCreatedScene } from '../../../../import/openCreatedScene';
import { isVideoMapPath } from '../../../../pixi/mosaicCanvas/video/videoMapFiles';
import { useStableCallback } from '../../../../react/hooks/useStableCallback';
import type { AssetService } from '../../../../services/AssetService';
import { showNotice } from '../../../../ui/notice';

/**
 * Imports Universal VTT files into a collection as scenes (several files that share a grid, the
 * floors of one if the GM chooses), of which the last that arrived opens, as a new scene is opened.
 * Where `stay` says so once they arrived, the scenes are only added.
 */
export type ImportMaps = (files: readonly File[], collectionId: string, stay?: () => boolean) => Promise<void>;

export interface UvttImportOptions {
  app: App;
  assetService: AssetService | null;
  /** The asset manager is open; map files dropped on its window are imported while it is. */
  isOpen: boolean;
  /** An element of the asset manager: drops are listened for in its document. */
  windowRef: RefObject<HTMLElement | null>;
  isMapCreatorOpen: boolean;
  /** Another dialog of the asset manager is open, which opening a scene would close with it. */
  isBusy: boolean;
  /** Where a map file dropped on the asset manager goes. */
  collectionId: string;
  /**
   * Takes the images and videos dropped on the asset manager's window, in the order dropped: they open a creator with them
   * (decision #12), where animated maps are named and tagged as images are. Images are taken only while no dialog is open.
   */
  onCreatorFiles: (files: File[]) => void;
  /** Runs once an imported scene is open: the asset manager closes then, as after a new scene. */
  onSceneOpened: () => void;
  /** Asks how files that can be the floors of one scene are imported; without it each file is a scene. */
  chooseFloors?: ChooseFloors;
}

const MANAGER_WINDOW = '.atlas-asset-manager-container';

/** The types a browser names the videos an animated map may be while they are dragged. */
const VIDEO_MAP_TYPES: ReadonlySet<string> = new Set(['video/webm', 'video/mp4', 'video/x-m4v']);

const isImageType = (type: string): boolean => type.startsWith('image/');

/** The files of `files` that are map files by their names: Universal VTT maps and animated maps. */
export function mapFilesAmong(files: readonly File[]): File[] {
  return files.filter((file) => isUvttFileName(file.name) || isVideoMapPath(file.name));
}

/**
 * Whether a drag carries a file the window imports: a map file, or an image while `images` says
 * images are taken. A drag names no files, only their types, and the browser knows none for a
 * Universal VTT file's extension: of the files of a type it knows, only videos and images are taken.
 */
export function mayCarryImport(transfer: Pick<DataTransfer, 'items'>, images: boolean): boolean {
  return Array.from(transfer.items).some((item) => item.kind === 'file'
    && (item.type === '' || VIDEO_MAP_TYPES.has(item.type) || (images && isImageType(item.type))));
}

/** What another plugin draws into a tab of the asset manager takes the drops on it for itself. */
const PLUGIN_TAB = '.atlas-asset-manager-plugin-tab__host';

function overManager(event: DragEvent): DataTransfer | null {
  const { target, dataTransfer } = event;
  return dataTransfer && target instanceof Element && target.closest(MANAGER_WINDOW) && !target.closest(PLUGIN_TAB) ? dataTransfer : null;
}

function sayNotMaps(files: readonly File[]): void {
  showNotice(tPointer('uvtt.notMaps', { count: files.length, files: formatList(files.map((file) => file.name)) }));
}

/**
 * The asset manager's import of map files: the function its map creator calls for Universal VTT
 * maps, and files dropped anywhere on its window, a folder tessera included: Universal VTT maps are
 * imported, images and videos open a creator with them. The scene of an import opens
 * only for the asset manager that started it, while it is still open and nothing else is open
 * in it that the scene would close: an import takes seconds, and the GM may have moved on.
 */
export function useUvttImport(options: UvttImportOptions): ImportMaps {
  const latest = useRef(options);
  latest.current = options;
  // Counts each opening, so one that closed and opened again is told from the one that asked
  const managerOpenings = useRef(0);
  const creatorOpenings = useRef(0);
  useEffect(() => { if (options.isOpen) managerOpenings.current++; }, [options.isOpen]);
  useEffect(() => { if (options.isMapCreatorOpen) creatorOpenings.current++; }, [options.isMapCreatorOpen]);

  const importMaps = useStableCallback(async (files: readonly File[], collectionId: string, stay?: () => boolean): Promise<void> => {
    const { app, assetService } = latest.current;
    if (!assetService || files.length === 0) return;
    const manager = managerOpenings.current;
    const creator = latest.current.isMapCreatorOpen ? creatorOpenings.current : null;

    const imported = await runUvttGroupImport(app, assetService, files, collectionId, latest.current.chooseFloors);
    const last = imported[imported.length - 1];
    const now = latest.current;
    if (!last || !now.isOpen || managerOpenings.current !== manager || now.isBusy) return;
    // A map creator that was not the one asking may hold images waiting to be created
    if (now.isMapCreatorOpen && creatorOpenings.current !== creator) return;
    if (stay?.()) return;
    if (await openCreatedScene(app, last.scenePath, last.name)) now.onSceneOpened();
  });

  // Listened for on the document, ahead of the manager's own handlers: a folder tessera takes
  // every drop on it for itself.
  useEffect(() => {
    if (!options.isOpen) return;
    // A dialog over the window takes the images dropped on it, or none.
    const takesImages = (): boolean => !latest.current.isBusy && !latest.current.isMapCreatorOpen;
    const onDragOver = (event: DragEvent): void => {
      const transfer = overManager(event);
      if (!transfer || !mayCarryImport(transfer, takesImages())) return;
      event.preventDefault();
      transfer.dropEffect = 'copy';
    };
    const onDrop = (event: DragEvent): void => {
      const transfer = overManager(event);
      if (!transfer) return;
      const files = Array.from(transfer.files);
      const maps = mapFilesAmong(files);
      const lookalikes = files.filter((file) => file.type === '' && !maps.includes(file));
      const images = takesImages() ? files.filter((file) => isImageType(file.type) && !maps.includes(file)) : [];
      // A drop that holds none of these is not for the import; it goes where it would have gone
      if (maps.length === 0 && lookalikes.length === 0 && images.length === 0) return;
      event.preventDefault();
      event.stopPropagation();
      if (lookalikes.length > 0) sayNotMaps(lookalikes);
      const forCreator = files.filter((file) => images.includes(file) || (maps.includes(file) && isVideoMapPath(file.name)));
      if (forCreator.length > 0) latest.current.onCreatorFiles(forCreator);
      const uvttFiles = maps.filter((file) => !isVideoMapPath(file.name));
      if (uvttFiles.length > 0) void importMaps(uvttFiles, latest.current.collectionId);
    };
    const doc = options.windowRef.current?.doc ?? activeDocument;
    doc.addEventListener('dragover', onDragOver, true);
    doc.addEventListener('drop', onDrop, true);
    return () => {
      doc.removeEventListener('dragover', onDragOver, true);
      doc.removeEventListener('drop', onDrop, true);
    };
  }, [options.isOpen, importMaps]);

  return importMaps;
}
