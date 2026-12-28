import { requestUrl } from 'obsidian';
import { isReleaseVersion } from '../changelog/version';
import { isRecord } from '../utils/guards';

/** A manifest is a few hundred bytes; anything far larger is not one. */
const MAX_MANIFEST_LENGTH = 64 * 1024;

export type FetchText = (url: string) => Promise<{ status: number; text: string }>;

/** Obsidian's `requestUrl`, which answers errors with their status instead of throwing. */
export const obsidianFetch: FetchText = async (url) => {
  const response = await requestUrl({ url, throw: false });
  return { status: response.status, text: response.text };
};

/** A file of a part's repository on its default branch, where Obsidian reads what to install. */
export function repositoryFileUrl(repository: string, file: 'manifest.json' | 'CHANGELOG.md'): string {
  return `https://raw.githubusercontent.com/${repository}/HEAD/${file}`;
}

/** A release's page on GitHub: Obsidian installs a plugin from the release tagged with its version alone. */
export function releasePageUrl(repository: string, version: string): string {
  return `https://github.com/${repository}/releases/tag/${encodeURIComponent(version)}`;
}

/**
 * The release Obsidian would install now of the plugin `id` from `repository`, or null when its manifest cannot be
 * read, names another plugin, names no release, or needs a newer Obsidian than `appSupports` allows. Never throws.
 */
export async function readPublishedVersion(fetch: FetchText, repository: string, id: string, appSupports: (minAppVersion: string) => boolean): Promise<string | null> {
  try {
    const { status, text } = await fetch(repositoryFileUrl(repository, 'manifest.json'));
    if (status !== 200 || typeof text !== 'string' || text.length > MAX_MANIFEST_LENGTH) return null;
    const manifest: unknown = JSON.parse(text);
    if (!isRecord(manifest)) return null;
    const { version, minAppVersion } = manifest;
    if (manifest.id !== id || !isReleaseVersion(version)) return null;
    if (typeof minAppVersion === 'string' && !appSupports(minAppVersion)) return null;
    return version;
  } catch {
    return null;
  }
}
