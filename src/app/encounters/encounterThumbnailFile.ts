import { TFile, type App } from 'obsidian';

/** Where encounter thumbnails are written; Atlas removes only files of this folder. */
export const ENCOUNTER_THUMBNAIL_DIR = 'atlas-vtt/assets/encounter-thumbnails';

const FOLDER_IN_URL = `/${ENCOUNTER_THUMBNAIL_DIR}/`;

/**
 * The vault path of the thumbnail an encounter's `thumbnailUrl` names, or null for one outside
 * the encounter thumbnails' folder. The URL is the resource address of the device that saved it
 * (`app://<id>/<absolute path>?<mtime>`), which no other device or vault can load, so the
 * thumbnail is found by its file name in this vault's folder.
 */
export function encounterThumbnailPath(url: string | undefined): string | null {
  if (!url) return null;
  let address = url.split('?')[0] ?? '';
  try {
    address = decodeURI(address);
  } catch {
    // A malformed escape is read as written.
  }
  const at = address.lastIndexOf(FOLDER_IN_URL);
  const name = at < 0 ? '' : address.slice(at + FOLDER_IN_URL.length);
  return name && !name.includes('/') ? `${ENCOUNTER_THUMBNAIL_DIR}/${name}` : null;
}

/** The thumbnail file of this vault an encounter's `thumbnailUrl` names (`encounterThumbnailPath`), or null. */
export function encounterThumbnailFile(app: App, url: string | undefined): TFile | null {
  const path = encounterThumbnailPath(url);
  const file = path ? app.vault.getAbstractFileByPath(path) : null;
  return file instanceof TFile ? file : null;
}
