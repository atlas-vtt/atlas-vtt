import 'obsidian';
import type { EventRef } from 'obsidian';

declare module 'obsidian' {
  interface Workspace {
    /** Triggered by Atlas VTT when asset metadata changed and open asset lists should reload. */
    on(name: 'atlas-vtt:refresh-assets', callback: () => unknown, ctx?: unknown): EventRef;
    /** Triggered by Atlas VTT when a scene's thumbnail was written; open lists showing scenes should refresh it. */
    on(name: 'atlas-vtt:scene-thumbnail-updated', callback: (mapPath: string) => unknown, ctx?: unknown): EventRef;
    /** Triggered by Atlas VTT when a map view finished opening a scene; lists of recent scenes should reorder. */
    on(name: 'atlas-vtt:scene-opened', callback: (sceneId: string) => unknown, ctx?: unknown): EventRef;
    /** Triggered by Atlas VTT when a collection's settings (conditions, grid defaults, widgets…) changed. */
    on(name: 'atlas-vtt:collection-settings-changed', callback: (collectionId: string) => unknown, ctx?: unknown): EventRef;
    /** Triggered by Atlas VTT when the statblock beside a note appeared or went (`NoteStatblockPanel`). */
    on(name: 'atlas-vtt:statblock-panel-changed', callback: () => unknown, ctx?: unknown): EventRef;
    /** Triggered by Atlas VTT when another plugin asks every open asset manager to close (`assetManager.close`). */
    on(name: 'atlas-vtt:close-asset-managers', callback: () => unknown, ctx?: unknown): EventRef;
    /** Triggered by Atlas VTT when its API (`src/app/api`) is ready for other plugins, with the API; again after every load. */
    on(name: 'atlas-vtt:api-ready', callback: (api: unknown) => unknown, ctx?: unknown): EventRef;
    /** Triggered by Atlas VTT when it unloads: what other plugins added to it is gone. */
    on(name: 'atlas-vtt:api-unload', callback: () => unknown, ctx?: unknown): EventRef;
  }
}
