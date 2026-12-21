import type { App, DataAdapter } from 'obsidian';
import { t } from '../i18n';

/**
 * The id this plugin had before it was listed as Atlas Books. Obsidian keeps a plugin's files in a folder named by its
 * id, so the books, readings and settings of a GM who used it are in that folder, and Atlas's own books file names
 * their provider by it.
 */
export const FORMER_PLUGIN_ID = 'atlas-statblock-importer';

/** What Obsidian installs from a release: the new plugin's own, never copied over. */
const RELEASE_FILES = new Set(['main.js', 'manifest.json', 'styles.css']);

/**
 * Kept in the plugin's folder from the copy's start: `copying` while it runs, so a copy cut short starts again over
 * what it left; `done` after, so the folder is never copied twice.
 */
const MARKER = 'moved-from.json';

export type FormerDisk = Pick<DataAdapter, 'exists' | 'list' | 'read' | 'write' | 'copy' | 'remove' | 'mkdir'>;

/** Whether the former plugin is turned on: both would hand Atlas their books, so this one waits until it is off. */
export function formerPluginOn(app: App): boolean {
  const registry: unknown = Reflect.get(app, 'plugins');
  const enabled: unknown = registry instanceof Object ? Reflect.get(registry, 'enabledPlugins') : undefined;
  return enabled instanceof Set && enabled.has(FORMER_PLUGIN_ID);
}

const nameIn = (dir: string, path: string): string => path.slice(dir.length + 1);
const ignoredTopEntry = (name: string): boolean => RELEASE_FILES.has(name) || name === MARKER || name.startsWith('.');

/** The files and folders of `dir` but the release's and dotfiles: what a plugin kept there. */
async function keptIn(disk: FormerDisk, dir: string): Promise<string[]> {
  if (!(await disk.exists(dir))) return [];
  const listed = await disk.list(dir);
  return [...listed.files, ...listed.folders].filter((path) => !ignoredTopEntry(nameIn(dir, path)));
}

/** The marker's state; one that cannot be read counts as a copy cut short. */
async function markerState(disk: FormerDisk, path: string): Promise<'copying' | 'done' | null> {
  if (!(await disk.exists(path))) return null;
  try {
    const value: unknown = JSON.parse(await disk.read(path));
    return value instanceof Object && Reflect.get(value, 'state') === 'done' ? 'done' : 'copying';
  } catch {
    return 'copying';
  }
}

/** Copies the folder's files over any of the same name, and its folders the same way; the release's files of the top folder stay out. */
async function copyFolder(disk: FormerDisk, from: string, to: string, top: boolean): Promise<void> {
  if (!(await disk.exists(to))) await disk.mkdir(to);
  const listed = await disk.list(from);
  for (const file of listed.files) {
    const name = nameIn(from, file);
    if (top && ignoredTopEntry(name)) continue;
    if (await disk.exists(`${to}/${name}`)) await disk.remove(`${to}/${name}`);
    await disk.copy(file, `${to}/${name}`);
  }
  for (const folder of listed.folders) {
    const name = nameIn(from, folder);
    if (top && ignoredTopEntry(name)) continue;
    await copyFolder(disk, folder, `${to}/${name}`, false);
  }
}

/**
 * Copies what the former plugin kept in its folder into this plugin's (`ownDir`), once, where this one keeps nothing
 * of its own yet. The former folder is never changed: the user removes it by uninstalling that plugin. Says whether it
 * moved anything; throws where a copy failed, which the next start takes up again.
 */
export async function takeOverFormer(disk: FormerDisk, configDir: string, ownDir: string): Promise<'moved' | 'none'> {
  const formerDir = `${configDir}/plugins/${FORMER_PLUGIN_ID}`;
  if (formerDir === ownDir) return 'none';
  const markerPath = `${ownDir}/${MARKER}`;
  const state = await markerState(disk, markerPath);
  if (state === 'done') return 'none';
  const kept = await keptIn(disk, formerDir);
  if (kept.length === 0) return 'none';
  if (state === null && (await keptIn(disk, ownDir)).length > 0) return 'none';
  if (!(await disk.exists(ownDir))) await disk.mkdir(ownDir);
  await disk.write(markerPath, JSON.stringify({ from: FORMER_PLUGIN_ID, state: 'copying' }));
  await copyFolder(disk, formerDir, ownDir, true);
  await disk.write(markerPath, JSON.stringify({ from: FORMER_PLUGIN_ID, state: 'done' }));
  return 'moved';
}

/**
 * Settles the former plugin before this one starts: says whether to start. Not while the former one is on, and not
 * after a copy that failed, where the books would start half there; the user is told either way, and of a move once.
 */
export async function settleFormer(app: App, ownDir: string, tell: (message: string) => void): Promise<boolean> {
  if (formerPluginOn(app)) {
    tell(t('former.on'));
    return false;
  }
  try {
    if ((await takeOverFormer(app.vault.adapter, app.vault.configDir, ownDir)) === 'moved') tell(t('former.moved'));
    return true;
  } catch (error) {
    console.error(`[Atlas Books] The files of ${FORMER_PLUGIN_ID} could not be copied`, error);
    tell(t('former.failed'));
    return false;
  }
}
