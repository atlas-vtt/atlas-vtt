import type { App } from 'obsidian';
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { AtlasSignIn, BOOKS_ICON, booksSignIn, changelogNotes } from '../../src/atlas/companionSignIn';

/** Obsidian whose registry holds Atlas with `api`, and Atlas's announcements to make. */
function obsidianWith(api: unknown): { app: App; atlas: { api?: unknown }; fire: (name: string) => void } {
  const listeners = new Map<string, Set<() => void>>();
  const atlas: { api?: unknown } = api === undefined ? {} : { api };
  const app = {
    plugins: { plugins: { 'atlas-vtt': atlas } },
    workspace: {
      on: (name: string, listener: () => void) => { listeners.set(name, (listeners.get(name) ?? new Set()).add(listener)); return listener; },
      offref: (listener: () => void) => { for (const set of listeners.values()) set.delete(listener); },
    },
  } as unknown as App;
  return { app, atlas, fire: (name) => listeners.get(name)?.forEach((listener) => listener()) };
}

/** An Atlas API 0.4 that records who signed in and who signed out. */
function atlasWithCompanions() {
  const signedIn: unknown[] = [];
  const signedOut = vi.fn();
  return { signedIn, signedOut, api: { apiVersion: { major: 0, minor: 3 }, companions: { signIn: (companion: unknown) => { signedIn.push(companion); return signedOut; } } } };
}

describe('Books signs in to Atlas\'s updates window', () => {
  it('signs in when it loads after Atlas, and once more for an Atlas that loaded again', () => {
    const first = atlasWithCompanions();
    const { app, atlas, fire } = obsidianWith(first.api);
    const signIn = new AtlasSignIn(app, booksSignIn('atlas-books'));
    signIn.start();
    fire('atlas-vtt:api-ready');
    expect(first.signedIn).toHaveLength(1);
    fire('atlas-vtt:api-unload');
    delete atlas.api;
    const second = atlasWithCompanions();
    atlas.api = second.api;
    fire('atlas-vtt:api-ready');
    expect(second.signedIn).toEqual([expect.objectContaining({ id: 'atlas-books', repository: 'atlas-vtt/atlas-books', needsApi: { major: 0, minor: 3 } })]);
    signIn.stop();
    expect(second.signedOut).toHaveBeenCalledOnce();
    fire('atlas-vtt:api-ready');
    expect(second.signedIn).toHaveLength(1);
  });

  it('signs in when Atlas announces its API after Books loaded', () => {
    const { app, atlas, fire } = obsidianWith(undefined);
    const signIn = new AtlasSignIn(app, booksSignIn('atlas-books'));
    signIn.start();
    const later = atlasWithCompanions();
    atlas.api = later.api;
    fire('atlas-vtt:api-ready');
    expect(later.signedIn).toHaveLength(1);
  });

  it('leaves an Atlas without companions alone, and survives one that throws', () => {
    const { app } = obsidianWith({ apiVersion: { major: 0, minor: 3 } });
    expect(() => new AtlasSignIn(app, booksSignIn('atlas-books')).start()).not.toThrow();
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const broken = obsidianWith({ companions: { signIn: () => { throw new Error('no'); } } });
    expect(() => new AtlasSignIn(broken.app, booksSignIn('atlas-books')).start()).not.toThrow();
    expect(error).toHaveBeenCalledOnce();
  });

  it('hands in its own CHANGELOG.md, newest first, and its icon as a picture that needs no network', () => {
    const notes = booksSignIn('atlas-books').notes;
    expect(notes).toEqual(changelogNotes(readFileSync(new URL('../../CHANGELOG.md', import.meta.url), 'utf8')));
    const { version } = JSON.parse(readFileSync(new URL('../../manifest.json', import.meta.url), 'utf8')) as { version: string };
    expect(notes[0]!.version, 'the notes of the version being released').toBe(version);
    expect(notes[0]!.markdown.startsWith('- ')).toBe(true);
    expect(notes.at(-1)!.version).toBe('0.1.0');
    expect(BOOKS_ICON.startsWith('data:image/svg+xml,')).toBe(true);
    expect(decodeURIComponent(BOOKS_ICON)).not.toMatch(/href|url\((?!#)/i);
  });
});
