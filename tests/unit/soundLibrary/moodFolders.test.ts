import { describe, expect, it } from 'vitest';
import type { Mood } from '../../../src/app/sound/soundTypes';
import { cleanFolder, folderKey, groupMoodsByFolder, MOOD_FOLDER_MAX, moodFolderKey, moodNumbers } from '../../../src/app/soundLibrary/moodFolders';

const mood = (id: string, order: number, folder?: string): Mood => ({
  id,
  name: id,
  order,
  fadeSeconds: 1,
  music: 'none',
  layers: [],
  ...(folder !== undefined && { folder }),
});

describe('mood folders', () => {
  it('trims, cuts and compares names without case or surrounding space', () => {
    expect(cleanFolder('  Tavern  ')).toBe('Tavern');
    expect(cleanFolder('x'.repeat(MOOD_FOLDER_MAX + 20))).toHaveLength(MOOD_FOLDER_MAX);
    expect(cleanFolder('   ')).toBeNull();
    expect(folderKey(' Battle ')).toBe('battle');
    expect(moodFolderKey({})).toBe('');
    expect(moodFolderKey({ folder: ' Battle ' })).toBe('battle');
  });

  it('groups moods by folder, keeping their order and those without a folder apart', () => {
    const groups = groupMoodsByFolder([
      mood('a', 1, 'Battle'),
      mood('b', 2),
      mood('c', 3, 'Tavern'),
      mood('d', 4, 'battle'),
    ]);
    expect(groups.folded).toBe(true);
    expect(groups.loose.map((one) => one.id)).toEqual(['b']);
    expect(groups.folders.map((folder) => ({ key: folder.key, name: folder.name, ids: folder.moods.map((one) => one.id) }))).toEqual([
      { key: 'battle', name: 'Battle', ids: ['a', 'd'] },
      { key: 'tavern', name: 'Tavern', ids: ['c'] },
    ]);
  });

  it('shows no headings when no mood names a folder', () => {
    const groups = groupMoodsByFolder([mood('a', 1), mood('b', 2)]);
    expect(groups).toMatchObject({ folded: false, folders: [] });
    expect(groups.loose.map((one) => one.id)).toEqual(['a', 'b']);
  });

  it('numbers each mood by its place in its own folder', () => {
    const groups = groupMoodsByFolder([
      mood('loose-1', 1),
      mood('battle-1', 2, 'Battle'),
      mood('battle-2', 3, 'Battle'),
      mood('tavern-1', 4, 'Tavern'),
      mood('loose-2', 5),
    ]);
    expect(Object.fromEntries(moodNumbers(groups))).toEqual({
      'loose-1': 1,
      'loose-2': 2,
      'battle-1': 1,
      'battle-2': 2,
      'tavern-1': 1,
    });
  });
});
