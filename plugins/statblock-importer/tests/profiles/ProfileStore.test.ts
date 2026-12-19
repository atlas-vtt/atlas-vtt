import { describe, expect, it } from 'vitest';
import { ProfileStore } from '../../src/profiles/ProfileStore';
import type { ProfileVault } from '../../src/profiles/profileVault';
import { profileFixture } from './profileFixtures';

/** The vault as a map of paths to text. */
class MemoryVault implements ProfileVault {
  readonly files = new Map<string, string>();
  profilePaths(): string[] {
    return [...this.files.keys()].filter((path) => path.endsWith('.atlasprofile'));
  }
  read(path: string): Promise<string> {
    const text = this.files.get(path);
    return text === undefined ? Promise.reject(new Error(path)) : Promise.resolve(text);
  }
}

const text = (profile: unknown): string => `${JSON.stringify(profile, null, 2)}\n`;

describe('the profile store', () => {
  it('lets the lower path hold an id two files claim, refuses shipped ids and broken files, and reads a newer format as it can', async () => {
    const vault = new MemoryVault();
    const profile = profileFixture();
    vault.files.set('b/copy.atlasprofile', text(profile));
    vault.files.set('a/first.atlasprofile', text(profile));
    vault.files.set('c/shipped.atlasprofile', JSON.stringify({ ...profile, id: 'builtin:layout-a' }));
    vault.files.set('d/broken.atlasprofile', '{ not json');
    vault.files.set('e/newer.atlasprofile', JSON.stringify({ ...profile, id: 'newer-layout-zzzzzz', version: 3, extra: true }));
    const shipped = profileFixture({ id: 'builtin:layout-z', name: 'Known layout Z' });
    const store = new ProfileStore(vault, [shipped]);
    await store.load();
    expect(store.get(profile.id)?.path).toBe('a/first.atlasprofile');
    expect(store.problems().map((problem) => problem.path).sort()).toEqual(['b/copy.atlasprofile', 'c/shipped.atlasprofile', 'd/broken.atlasprofile']);
    const newer = store.get('newer-layout-zzzzzz');
    expect(newer?.readOnly).toBe(true);
    expect(store.get(shipped.id)?.builtIn).toBe(true);
    expect(store.profiles().map((entry) => entry.id)).toContain(shipped.id);
  });
});
