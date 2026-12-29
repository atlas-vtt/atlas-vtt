import type { App, EventRef } from 'obsidian';
import changelog from '../../CHANGELOG.md?raw';
import { callOf } from './apiShape';
import { API_READY_EVENT, API_UNLOAD_EVENT, API_VERSION, atlasApiOf } from './atlas';

/** One release of Books, as Atlas's updates window takes it. */
export interface CompanionNote {
  readonly version: string;
  readonly markdown: string;
}

/** What Books tells Atlas about itself (API 0.4, `companions.signIn`), so Atlas's updates window shows it beside Atlas. */
export interface CompanionSignIn {
  readonly id: string;
  readonly repository: string;
  readonly needsApi: { readonly major: number; readonly minor: number };
  readonly icon: string;
  readonly notes: readonly CompanionNote[];
}

const BOOK = 'M12 7v14M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z';

/** An open book on brown leather, so Books is told from Atlas's own icon beside it. */
export const BOOKS_ICON = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="l" x1="0.3" y1="0" x2="0.7" y2="1">'
  + '<stop offset="0" stop-color="#4d3b2a"/><stop offset="1" stop-color="#33271c"/></linearGradient></defs>'
  + '<rect width="64" height="64" fill="url(#l)"/><g transform="translate(14 14) scale(1.5)" fill="none" stroke="#e6d3a8"'
  + ` stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${BOOK}"/></g></svg>`,
)}`;

const RELEASE = /^##[ \t]+(\d+\.\d+\.\d+)[ \t]*$/;

/** The releases of a `CHANGELOG.md` as Books writes it: a `## x.y.z` heading over each one's bullets, newest first. */
export function changelogNotes(text: string): CompanionNote[] {
  const notes: { version: string; lines: string[] }[] = [];
  for (const line of text.split(/\r?\n/)) {
    const release = RELEASE.exec(line);
    if (release) notes.push({ version: release[1]!, lines: [] });
    else if (/^#{1,2}[ \t]/.test(line)) notes.push({ version: '', lines: [] });
    else notes.at(-1)?.lines.push(line);
  }
  return notes.filter((note) => note.version !== '').map((note) => ({ version: note.version, markdown: note.lines.join('\n').trim() }));
}

export function booksSignIn(id: string): CompanionSignIn {
  return { id, repository: 'atlas-vtt/atlas-books', needsApi: API_VERSION, icon: BOOKS_ICON, notes: changelogNotes(changelog) };
}

/**
 * Signs Books in to Atlas's updates window whenever an Atlas with `companions` hands out its API: on
 * `atlas-vtt:api-ready`, and at once where Atlas loaded first. An Atlas without it leaves Books as it was.
 */
export class AtlasSignIn {
  private api: unknown = undefined;
  private signOut: (() => void) | null = null;
  private refs: EventRef[] = [];

  constructor(private readonly app: App, private readonly companion: CompanionSignIn) {}

  start(): void {
    const { workspace } = this.app;
    this.refs = [
      workspace.on(API_READY_EVENT, () => this.signIn(atlasApiOf(this.app))),
      workspace.on(API_UNLOAD_EVENT, () => this.signIn(undefined)),
    ];
    this.signIn(atlasApiOf(this.app));
  }

  stop(): void {
    for (const ref of this.refs) this.app.workspace.offref(ref);
    this.refs = [];
    this.signIn(undefined);
  }

  private signIn(api: unknown): void {
    if (api === this.api) return;
    this.signOut?.();
    this.signOut = null;
    this.api = api;
    const signIn = api === undefined ? null : callOf(Reflect.get(Object(api), 'companions'), 'signIn');
    if (!signIn) return;
    try {
      const signOut: unknown = signIn(this.companion);
      this.signOut = typeof signOut === 'function' ? () => { Reflect.apply(signOut, undefined, []); } : null;
    } catch (error: unknown) {
      console.error('[Atlas Books] Atlas could not take the sign-in', error);
    }
  }
}
