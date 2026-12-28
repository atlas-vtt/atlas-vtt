import type { ApiVersion, Remove } from '../../api/apiTypes';
import type { ReleaseNote } from '../../changelog/types';

/** Who stands behind a companion: Atlas's makers (`officialCompanion`), or a community author, as far as its manifest names one. */
export type CompanionMaker = { readonly official: true } | { readonly official: false; readonly author: string | null };

/** A companion that signed in, as the updates window shows it. */
export interface Companion {
  readonly id: string;
  readonly name: string;
  readonly maker: CompanionMaker;
  /** `owner/name` on GitHub. */
  readonly repository: string;
  /** Its manifest's version when it signed in. */
  readonly installed: string;
  readonly needsApi: ApiVersion;
  /** A data URL, or null for none. */
  readonly icon: string | null;
  /** Newest first. */
  readonly notes: readonly ReleaseNote[];
}

/** The companions that signed in, one per id: the one source the updates window and the update check read. */
export class CompanionRegistry {
  private readonly byId = new Map<string, Companion>();
  private listed: readonly Companion[] = [];
  private readonly listeners = new Set<() => void>();

  /** Replaces a companion of the same id; the `Remove` of the one replaced does nothing from then on. */
  signIn(companion: Companion): Remove {
    this.byId.set(companion.id, companion);
    this.changed();
    return () => {
      if (this.byId.get(companion.id) !== companion) return;
      this.byId.delete(companion.id);
      this.changed();
    };
  }

  /** In the order they signed in; a new array on every change. */
  list = (): readonly Companion[] => this.listed;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  clear(): void {
    if (this.byId.size === 0) return;
    this.byId.clear();
    this.changed();
  }

  private changed(): void {
    this.listed = Object.freeze([...this.byId.values()]);
    for (const listener of [...this.listeners]) listener();
  }
}

/** Atlas's companions while it runs; cleared when it unloads (`registerAtlasApi`). */
export const companions = new CompanionRegistry();
