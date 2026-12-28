import { describe, expect, it } from 'vitest';
import { liesIn, MAX_PLAYER_FOLDERS, movedPlayerFolders, offeredPlayerFolders, readPlayerFolders, withPlayerFolder } from '../../src/app/campaigns/playerFolders';

describe('the folders a campaign opens to its players', () => {
  it('reads vault folders, each once, and nothing that would open the whole vault or a hidden folder', () => {
    expect(readPlayerFolders(['Rules/', ' Rules ', '/Spells/Level 1', '', '/', '  ', '.', '..', 'Rules/../GM', '.obsidian', 7, null])).toEqual(['Rules', 'Spells/Level 1']);
    for (const broken of [undefined, 'Rules', { 0: 'Rules' }]) expect(readPlayerFolders(broken)).toEqual([]);
  });

  it('holds what lies in a folder at any depth, and nothing beside it', () => {
    expect(['Rules/Rest.md', 'Rules/a/b.md', 'Rules.md', 'Rules', 'Rules GM/x.md', 'rules/x.md', 'GM/Rules/x.md'].map((path) => liesIn(path, ['Rules']))).toEqual([true, true, false, false, false, false, false]);
    expect(liesIn('Rules/x.md', [])).toBe(false);
  });

  it('adds a folder once, in place of those that lie in it', () => {
    expect(withPlayerFolder(['Rules/Old', 'Spells'], 'Rules')).toEqual(['Rules', 'Spells']);
    expect(withPlayerFolder(['Rules'], 'Rules/Old')).toEqual(['Rules']);
    expect(withPlayerFolder(['Rules'], '/')).toEqual(['Rules']);
  });

  it('adds none beyond the most it reads back', () => {
    const full = Array.from({ length: MAX_PLAYER_FOLDERS }, (_, index) => `Folder ${index}/Notes`);
    expect(withPlayerFolder(full, 'Another')).toEqual(full);
    expect(withPlayerFolder(full, 'Folder 1')).toHaveLength(MAX_PLAYER_FOLDERS);
    expect(readPlayerFolders(withPlayerFolder(full.slice(1), 'Another'))).toContain('Another');
  });

  it('offers what is not open yet, Atlas\'s own folders last', () => {
    expect(offeredPlayerFolders(['/', 'atlas-vtt', 'atlas-vtt/campaigns', 'Spells', 'Rules', 'Rules/Old', '.trash'], ['Rules'])).toEqual(['Spells', 'atlas-vtt', 'atlas-vtt/campaigns']);
  });

  it('follows a folder that moved, or one it lies in, and says where none did', () => {
    expect(movedPlayerFolders(['Party/Rules', 'Spells'], 'Party', 'Group')).toEqual(['Group/Rules', 'Spells']);
    expect(movedPlayerFolders(['Rules'], 'Rules GM', 'GM')).toBeNull();
    expect(movedPlayerFolders(['Party', 'Rules'], 'Party', 'Rules/Party')).toEqual(['Rules']);
    expect(movedPlayerFolders(['Party', 'Rules'], 'Party', '.hidden/Party')).toEqual(['Rules']);
  });
});
