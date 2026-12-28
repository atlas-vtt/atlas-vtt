import { afterEach, expect, it, vi } from 'vitest';
import manifest from '../../../plugins/statblock-importer/manifest.json';
import type { App } from 'obsidian';
import { createAtlasApi } from '../../../src/app/api/atlasApi';
import { companions } from '../../../src/app/updates/companions/CompanionRegistry';
import { AtlasSignIn, booksSignIn } from '../../../plugins/statblock-importer/src/atlas/companionSignIn';

afterEach(() => companions.clear());

/** Books as it ships, signing in to Atlas's real API through Obsidian's registry: both sides as they meet in a vault. */
it('shows Books in Atlas\'s updates window with Atlas\'s name for it, its version from Obsidian and its notes', () => {
  const listeners = new Map<string, () => void>();
  const plugins: Record<string, unknown> = {};
  const app = {
    plugins: { plugins, manifests: { 'atlas-books': manifest } },
    workspace: { on: (name: string, listener: () => void) => { listeners.set(name, listener); return listener; }, offref: vi.fn() },
  } as unknown as App;
  let running: App | null = app;
  plugins['atlas-vtt'] = { api: createAtlasApi(app, () => running, '0.25.0') };
  const signIn = new AtlasSignIn(app, booksSignIn('atlas-books'));
  signIn.start();
  expect(companions.list()).toEqual([expect.objectContaining({
    id: 'atlas-books', name: 'Books', maker: { official: true }, repository: 'atlas-vtt/atlas-books', installed: manifest.version, needsApi: { major: 0, minor: 3 },
  })]);
  const [books] = companions.list();
  expect(books!.icon).toMatch(/^data:image\/svg\+xml,/);
  expect(books!.notes[0]).toMatchObject({ version: manifest.version, markdown: expect.stringMatching(/^- \S/) });
  expect(books!.notes).toContainEqual(expect.objectContaining({ version: '0.1.4', markdown: expect.stringMatching(/^- Dark pages:/) }));
  signIn.stop();
  expect(companions.list()).toEqual([]);
  // Atlas unloaded: a sign-in through the API it left behind does nothing.
  running = null;
  new AtlasSignIn(app, booksSignIn('atlas-books')).start();
  expect(companions.list()).toEqual([]);
});
