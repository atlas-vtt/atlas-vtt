import type { App } from 'obsidian';
import { writeAssetFile } from '../services/storedArt';
import { lookPictures, movedLook } from '../tokenLooks/lookPictures';
import type { TokenLook } from '../tokenLooks/lookTypes';
import { newId } from '../utils/ids';

/**
 * Pictures a plugin put on a card of the token creator (`TokenEdit.set`), held in memory until the GM saves the card:
 * a look on a card names one by a path of this kind, which names no file of the vault.
 */
const STAGED = 'atlas-staged:';

interface Staged {
  readonly blob: Blob;
  readonly extension: string;
  url: string | null;
}

const staged = new Map<string, Staged>();

export const isStaged = (path: string): boolean => path.startsWith(STAGED);

/** Holds `data` until the card is saved; the path a look names it by. */
export function stagePicture(data: ArrayBuffer, extension: string, mime: string): string {
  const path = `${STAGED}${newId('picture')}.${extension}`;
  staged.set(path, { blob: new Blob([data], { type: mime }), extension, url: null });
  return path;
}

/** Where a card draws a staged picture from; null for one released. */
export function stagedUrl(path: string): string | null {
  const entry = staged.get(path);
  if (!entry) return null;
  entry.url ??= URL.createObjectURL(entry.blob);
  return entry.url;
}

/**
 * `look` with each staged picture written into Atlas's assets folder (`written` learns each path, so a save that fails
 * can take it back); the look itself where it names none. Throws where one was released: no card holds it.
 */
export async function storeStaged(app: App, look: TokenLook | undefined, name: string, written: (path: string) => void): Promise<TokenLook | undefined> {
  const pending = lookPictures(look).filter(isStaged);
  if (!look || pending.length === 0) return look;
  const paths = new Map<string, string>();
  for (const path of pending) {
    const entry = staged.get(path);
    if (!entry) throw new Error(`The picture ${path} of the card is gone`);
    const stored = await writeAssetFile(app, name, await entry.blob.arrayBuffer(), entry.extension);
    written(stored);
    paths.set(path, stored);
  }
  return movedLook(look, (path) => paths.get(path) ?? null) ?? look;
}

const holders = new Set<() => Iterable<string>>();

/** Keeps every staged picture `held` names while it is registered (an open creator's cards); returns what ends it. */
export function holdStaged(held: () => Iterable<string>): () => void {
  holders.add(held);
  return () => { holders.delete(held); };
}

/** Lets go of every staged picture no holder and `keep` (a closed creator's draft) names. */
export function releaseStaged(keep: Iterable<string>): void {
  const kept = new Set(keep);
  for (const held of holders) for (const path of held()) kept.add(path);
  dropStaged([...staged.keys()].filter((path) => !kept.has(path)));
}

/** Lets go of the staged pictures `paths` names: those of cards no creator took. */
export function dropStaged(paths: Iterable<string>): void {
  for (const path of paths) {
    const entry = staged.get(path);
    if (entry?.url) URL.revokeObjectURL(entry.url);
    staged.delete(path);
  }
}
