import { normalizePath, TFile, type App } from 'obsidian';
import { headerOf } from '../imageProcessing/imageDimensions';
import { GLOBAL_ASSETS_DIR } from '../services/assetPaths';
import { ImageDisplayService } from '../services/ImageDisplayService';
import { takesExtension } from '../utils/assetFormats';
import { sha256 } from '../utils/hashing';
import { safeFileName } from '../services/musicBundle/musicBundleFormat';
import { stillRunning, type Running } from './apiRunning';
import { apiError } from './apiError';
import { isArrayBuffer } from '../utils/guards';
import { subscribeToHandouts } from '../packages/components/player-window-bar/playerHandout';
import type { Remove } from './apiTypes';

const SHOW_IMAGE = 'playerView.showImage';

/**
 * Where a picture a plugin shows to players is kept while it is shown: one file in Atlas's assets folder. It is named
 * by its content, so the online table's upload, its log and the players' cache, which go by the bytes, never mistake
 * one handout for the one before; the one before is taken away, so handouts never pile up in the vault.
 */
export const HANDOUT_FOLDER = `${GLOBAL_ASSETS_DIR}/handouts`;

/** The formats a handout is taken in: those the player view shows as they are. */
const HANDOUT_FORMATS = new Set(['png', 'webp']);

/** The picture's format, read from its bytes; throws, with what is wrong, for bytes that are no PNG or WebP. */
function handoutFormat(bytes: ArrayBuffer): string {
  const format = headerOf(new DataView(bytes))?.format;
  if (format === undefined || !HANDOUT_FORMATS.has(format) || !takesExtension('shown-image', format)) {
    throw apiError(SHOW_IMAGE, 'the image is no PNG or WebP.');
  }
  return format;
}

/** The file's name, which the table's log shows the GM: the handout's own name as every disk takes it, and its content's hash. */
function handoutName(name: string, hash: string, format: string): string {
  return `${safeFileName(name, 'Handout')} ${hash.slice(0, 16)}.${format}`;
}

async function folderOf(app: App, path: string): Promise<void> {
  for (const folder of [GLOBAL_ASSETS_DIR, path]) {
    if (!app.vault.getFolderByPath(folder)) await app.vault.createFolder(folder);
  }
}

/**
 * `playerView.showImage`: the picture written to the handout file and shown to players as any image of the vault is
 * (`ImageDisplayService.displayImageOnPlayerView`, which an online table stands in front of), so it counts as a
 * handout and the player window's bar takes it back. Resolves with whether players are shown a picture then: where
 * they are, the handouts shown before are taken away; where they are not (no player window, no table), the display
 * has said so, the file just written goes again and the one before stays as it was.
 */
export async function showPlayerImage(app: App, running: Running, image: unknown, name: unknown): Promise<boolean> {
  if (!isArrayBuffer(image)) throw apiError(SHOW_IMAGE, 'the image is no ArrayBuffer.');
  const format = handoutFormat(image);
  // The caller may use its buffer again at once: what is hashed and what is written later are the same bytes.
  const bytes = image.slice(0);
  const display = ImageDisplayService.getInstance();
  if (!display) throw apiError(SHOW_IMAGE, 'Atlas shows no images now.');
  const path = normalizePath(`${HANDOUT_FOLDER}/${handoutName(typeof name === 'string' ? name : '', await sha256(bytes), format)}`);
  await stillRunning(running, folderOf(app, HANDOUT_FOLDER));
  const held = app.vault.getFileByPath(path);
  const file = held ?? await stillRunning(running, app.vault.createBinary(path, bytes));
  await display.displayImageOnPlayerView(file);
  const others = (): TFile[] => app.vault.getFolderByPath(HANDOUT_FOLDER)?.children.filter((child): child is TFile => child instanceof TFile && child.path !== path) ?? [];
  if (!display.isImageDisplayed()) {
    if (!held) await app.fileManager.trashFile(file);
    return false;
  }
  for (const old of others()) await app.fileManager.trashFile(old);
  return true;
}

const handoutWatches = new Set<Remove>();

/**
 * `playerView.onHandoutChange`: `listener` hears what the player window bar's take-back follows, until it is removed or
 * Atlas unloads (`releaseHandoutWatches`). A throw of the plugin's listener stays its own.
 */
export function watchHandouts(listener: unknown): Remove {
  if (typeof listener !== 'function') return () => undefined;
  const stopHearing = subscribeToHandouts(() => {
    try {
      Reflect.apply(listener, undefined, []);
    } catch (error) {
      console.error('[Atlas] A plugin\'s handout listener failed:', error);
    }
  });
  const stop = (): void => {
    if (handoutWatches.delete(stop)) stopHearing();
  };
  handoutWatches.add(stop);
  return stop;
}

/** Ends every `playerView.onHandoutChange`, when Atlas unloads. */
export function releaseHandoutWatches(): void {
  for (const stop of [...handoutWatches]) stop();
}
