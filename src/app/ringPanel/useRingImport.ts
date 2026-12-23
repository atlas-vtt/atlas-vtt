import { useRef, useState, type DragEvent } from 'react';
import type { App } from 'obsidian';
import type { ContextMenuEntry } from '../react/components/context-menu/AtlasContextMenu';
import { formatList, t } from '../i18n';
import { showNotice } from '../ui/notice';
import { runInBackground } from '../utils/backgroundTask';
import { droppedFiles } from './import/droppedFiles';
import { importRings, type ImportOutcome } from './import/importRings';
import { measureRingPicture } from './import/ringMeasurer';
import { pickFiles } from './pickFiles';

const ACCEPT = '.png,.webp,.avif,.gif,.apng,.webm,.json,.jpg,.jpeg';

/** What the import said, as one notice: how many rings came, and which files did not, each with its reason. */
export function importNotice({ added, refused }: ImportOutcome): string {
  const refusals = refused.map(({ name, reason }) => t('ringPanel.refusedFile', { name, reason: t(`ringPanel.refused.${reason}`) }));
  if (refusals.length === 0) return t('ringPanel.imported', { count: added.length });
  return t('ringPanel.importedSome', { count: added.length, refused: formatList(refusals) });
}

export interface RingImport {
  busy: boolean;
  done: number;
  total: number;
  dragging: boolean;
  /** Spread on the panel, which takes pictures and folders dropped onto it. */
  dropHandlers: {
    onDragEnter: (event: DragEvent) => void;
    onDragOver: (event: DragEvent) => void;
    onDragLeave: (event: DragEvent) => void;
    onDrop: (event: DragEvent) => void;
  };
  /** Import…: pictures, or a folder of them. */
  menuEntries: () => ContextMenuEntry[];
}

const hasFiles = (event: DragEvent): boolean => Array.from(event.dataTransfer.types).includes('Files');

/** The panel's import: by its button and by dropping, one import at a time, its progress on the button. */
export function useRingImport(app: App): RingImport {
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const depth = useRef(0);
  const run = (files: Promise<File[]>): void => {
    if (progress) return;
    setProgress({ done: 0, total: 0 });
    runInBackground(files
      .then((list) => importRings(app, list, measureRingPicture, (done, total) => setProgress({ done, total })))
      .then((outcome) => showNotice(importNotice(outcome)))
      .finally(() => setProgress(null)), 'Importing rings');
  };
  return {
    busy: progress !== null,
    done: progress?.done ?? 0,
    total: progress?.total ?? 0,
    dragging,
    dropHandlers: {
      onDragEnter: (event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        event.stopPropagation();
        depth.current += 1;
        setDragging(true);
      },
      onDragOver: (event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        event.stopPropagation();
        event.dataTransfer.dropEffect = 'copy';
      },
      onDragLeave: (event) => {
        event.stopPropagation();
        depth.current = Math.max(0, depth.current - 1);
        if (depth.current === 0) setDragging(false);
      },
      onDrop: (event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        event.stopPropagation();
        depth.current = 0;
        setDragging(false);
        run(droppedFiles(event.dataTransfer));
      },
    },
    menuEntries: () => [
      { type: 'item', label: t('ringPanel.importPictures'), icon: 'image', onClick: () => pickFiles(activeDocument, { accept: ACCEPT, multiple: true }, (files) => run(Promise.resolve(files))) },
      { type: 'item', label: t('ringPanel.importFolder'), icon: 'folder', onClick: () => pickFiles(activeDocument, { folder: true }, (files) => run(Promise.resolve(files))) },
    ],
  };
}
