import type { ReleaseNote } from '../../changelog/types';
import { repositoryFileUrl, type FetchText } from '../publishedVersion';
import { waitingNotes } from '../parts/shownNotes';
import { parseChangelog } from './changelogText';

/** The notes of a release that is not installed: being read, read (perhaps none of them), or not to be read. */
export type FetchedState =
  | { readonly state: 'loading' }
  | { readonly state: 'ready'; readonly notes: readonly ReleaseNote[] }
  | { readonly state: 'failed' };

/** A waiting part as far as its notes are read. */
export interface WaitingPart {
  readonly repository: string;
  readonly installed: string;
  readonly published: string;
}

const keyOf = (part: WaitingPart): string => `${part.repository} ${part.installed} ${part.published}`;

/**
 * The notes of waiting releases, read off each part's `CHANGELOG.md` only once its entry is selected, never before,
 * and kept in memory for the window's life. A failed read is tried again when the entry is selected again.
 */
export class FetchedNotes {
  private readonly states = new Map<string, FetchedState>();
  private readonly listeners = new Set<() => void>();
  private closed = false;
  private changes = 0;

  constructor(private readonly fetch: FetchText) {}

  get(part: WaitingPart): FetchedState | undefined {
    return this.states.get(keyOf(part));
  }

  /** Reads the notes unless they are read or being read. */
  load(part: WaitingPart): void {
    const key = keyOf(part);
    const state = this.states.get(key);
    if (this.closed || state?.state === 'loading' || state?.state === 'ready') return;
    this.set(key, { state: 'loading' });
    void this.read(part).then((next) => { if (!this.closed) this.set(key, next); });
  }

  /** Counts the changes, so React can tell one happened. */
  revision = (): number => this.changes;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  /** The window closed: answers arriving now change nothing. */
  close(): void {
    this.closed = true;
    this.listeners.clear();
  }

  private async read(part: WaitingPart): Promise<FetchedState> {
    try {
      const { status, text } = await this.fetch(repositoryFileUrl(part.repository, 'CHANGELOG.md'));
      if (status !== 200 || typeof text !== 'string') return { state: 'failed' };
      return { state: 'ready', notes: waitingNotes(parseChangelog(text), part.installed, part.published) };
    } catch {
      return { state: 'failed' };
    }
  }

  private set(key: string, state: FetchedState): void {
    this.states.set(key, state);
    this.changes += 1;
    for (const listener of [...this.listeners]) listener();
  }
}
