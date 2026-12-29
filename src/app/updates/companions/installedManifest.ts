import type { App } from 'obsidian';
import { isRecord } from '../../utils/guards';

/** What Obsidian's manifest of an installed plugin says about it. */
export interface InstalledManifest {
  readonly name: string;
  readonly author: string;
  readonly version: string;
}

const MAX_TEXT = 120;

const text = (value: unknown): string => (typeof value === 'string' ? value.trim().slice(0, MAX_TEXT) : '');

/**
 * The manifest of the installed plugin `id`, or null where Obsidian has none. Obsidian's registry of manifests
 * (`app.plugins.manifests`) is undocumented, so it is read through guards: an Obsidian without it has no companions.
 */
export function installedManifest(app: App, id: string): InstalledManifest | null {
  try {
    const plugins: unknown = Reflect.get(app, 'plugins');
    const manifests: unknown = isRecord(plugins) ? plugins.manifests : undefined;
    if (!isRecord(manifests) || !Object.hasOwn(manifests, id)) return null;
    const manifest: unknown = manifests[id];
    if (!isRecord(manifest) || manifest.id !== id) return null;
    const version = text(manifest.version);
    const name = text(manifest.name);
    return version && name ? { name, version, author: text(manifest.author) } : null;
  } catch {
    return null;
  }
}
