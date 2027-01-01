import { describe, expect, it } from 'vitest';
import { moodFolderCoverSrc, normalizeMoodFolderCover } from '../../../src/app/soundLibrary/moodFolderMeta';
import { createInMemoryApp, type InMemoryApp } from '../../mocks/inMemoryVault';

const VAULT = '/home/deck/Documents/DnD First';
const COVER = 'Root/Img/Древний Алтарь.jpg';

function appWithBase(base: string): InMemoryApp {
  const vault = createInMemoryApp({
    files: {
      [COVER]: 'picture',
      'Root/Img/cover.png': 'picture',
    },
  });
  Object.assign(vault.app.vault.adapter, {
    getFullPath: (path: string) => (path === '' ? base : `${base}/${path}`),
  });
  return vault;
}

describe('mood folder covers', () => {
  it('shows a vault image named by a vault path, an absolute path inside the vault, or a resource URL', () => {
    const { app } = appWithBase(VAULT);
    const expected = `app://vault/${COVER}`;
    expect(moodFolderCoverSrc(app, COVER)).toBe(expected);
    expect(moodFolderCoverSrc(app, `${VAULT}/${COVER}`)).toBe(expected);
    expect(moodFolderCoverSrc(app, `file:///home/deck/Documents/DnD%20First/${encodeURI(COVER)}`)).toBe(expected);
  });

  it('keeps a remote image address and ignores paths outside the vault or missing files', () => {
    const { app } = appWithBase(VAULT);
    expect(moodFolderCoverSrc(app, 'https://example.test/cover.png')).toBe('https://example.test/cover.png');
    expect(moodFolderCoverSrc(app, '/home/deck/Pictures/cover.png')).toBeNull();
    expect(moodFolderCoverSrc(app, 'Root/Img/missing.png')).toBeNull();
  });

  it('stores a local image path relative to the vault and keeps a remote address trimmed', () => {
    const { app } = appWithBase(VAULT);
    expect(normalizeMoodFolderCover(app, `  ${VAULT}/${COVER}  `)).toBe(COVER);
    expect(normalizeMoodFolderCover(app, 'Root\\Img\\cover.png')).toBe('Root/Img/cover.png');
    expect(normalizeMoodFolderCover(app, '  https://example.test/cover.png  ')).toBe('https://example.test/cover.png');
    expect(normalizeMoodFolderCover(app, '/home/deck/Pictures/cover.png')).toBe('/home/deck/Pictures/cover.png');
  });

  it('understands Windows paths inside the vault', () => {
    const base = 'C:\\Users\\gm\\Vault';
    const { app } = appWithBase(base);
    expect(moodFolderCoverSrc(app, 'C:\\Users\\gm\\Vault\\Root\\Img\\cover.png')).toBe('app://vault/Root/Img/cover.png');
  });
});
