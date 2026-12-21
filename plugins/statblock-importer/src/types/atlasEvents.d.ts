import 'obsidian';
import type { EventRef } from 'obsidian';

/** The workspace events Atlas VTT triggers for its API (`src/app/api/atlasApi.ts` in Atlas). */
declare module 'obsidian' {
  interface Workspace {
    on(name: 'atlas-vtt:api-ready', callback: (api: unknown) => unknown, ctx?: unknown): EventRef;
    on(name: 'atlas-vtt:api-unload', callback: (api: unknown) => unknown, ctx?: unknown): EventRef;
  }
}
