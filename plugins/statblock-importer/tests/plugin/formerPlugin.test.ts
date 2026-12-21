import { describe, expect, it, vi } from 'vitest';
import { App } from 'obsidian';
import { FORMER_PLUGIN_ID, formerPluginOn, settleFormer, takeOverFormer, type FormerDisk } from '../../src/plugin/formerPlugin';
import { t } from '../../src/i18n';

const OLD = `.obsidian/plugins/${FORMER_PLUGIN_ID}`;
const OWN = '.obsidian/plugins/atlas-books';

/** A plugin folder tree as Obsidian's adapter shows it: files with their text, folders listed by what they hold. */
function folderDisk(files: Record<string, string>): FormerDisk & { files: Map<string, string>; failCopyOf: Set<string> } {
  const held = new Map(Object.entries(files));
  const failCopyOf = new Set<string>();
  const folders = new Set<string>();
  const under = (path: string): string[] => [...held.keys(), ...folders].filter((each) => each.startsWith(`${path}/`));
  const folderOf = (path: string): Set<string> => new Set([...held.keys(), ...folders].filter((each) => each.startsWith(`${path}/`)).map((each) => `${path}/${each.slice(path.length + 1).split('/')[0]}`));
  return {
    files: held,
    failCopyOf,
    exists: async (path) => held.has(path) || folders.has(path) || under(path).length > 0,
    list: async (path) => {
      const children = [...folderOf(path)];
      return { files: children.filter((each) => held.has(each)), folders: children.filter((each) => !held.has(each)) };
    },
    read: async (path) => {
      const text = held.get(path);
      if (text === undefined) throw new Error(`No file ${path}`);
      return text;
    },
    write: async (path, text) => { held.set(path, text); },
    copy: async (from, to) => {
      if (failCopyOf.has(from)) throw new Error(`Cannot copy ${from}`);
      if (held.has(to)) throw new Error('Destination file already exists!');
      const text = held.get(from);
      if (text === undefined) throw new Error(`No file ${from}`);
      held.set(to, text);
    },
    remove: async (path) => { held.delete(path); },
    mkdir: async (path) => { folders.add(path); },
  };
}

const FORMER_DATA = {
  [`${OLD}/main.js`]: 'old code',
  [`${OLD}/manifest.json`]: '{"id":"atlas-statblock-importer"}',
  [`${OLD}/styles.css`]: 'old styles',
  [`${OLD}/.hotreload`]: '',
  [`${OLD}/data.json`]: '{"pageLayout":"single"}',
  [`${OLD}/books.json`]: '{"books":[]}',
  [`${OLD}/drafts/abc.json`]: 'draft',
  [`${OLD}/reader/abc.json`]: 'reader',
  [`${OLD}/readings/abc.json`]: 'reading',
  [`${OLD}/pdfs/abc.json`]: 'pdf',
  [`${OLD}/teaching/abc.json`]: 'teaching',
  [`${OLD}/recognition/abc.json`]: 'recognition',
  [`${OLD}/covers/abc.jpg`]: 'cover',
  [`${OLD}/search/abc.json`]: 'index',
};
const OWN_RELEASE = { [`${OWN}/main.js`]: 'new code', [`${OWN}/manifest.json`]: '{"id":"atlas-books"}', [`${OWN}/styles.css`]: 'new styles', [`${OWN}/.hotreload`]: '' };

const ownData = (disk: { files: Map<string, string> }): Record<string, string> => Object.fromEntries([...disk.files].filter(([path]) => path.startsWith(`${OWN}/`) && !path.endsWith('/moved-from.json')).map(([path, text]) => [path.slice(OWN.length + 1), text]));

describe('Atlas Books taking over the folder of the plugin it replaces', () => {
  it('copies every file the former plugin kept, but its own code and dotfiles, and leaves the former folder whole', async () => {
    const disk = folderDisk({ ...FORMER_DATA, ...OWN_RELEASE });
    expect(await takeOverFormer(disk, '.obsidian', OWN)).toBe('moved');
    expect(ownData(disk)).toEqual({
      'main.js': 'new code', 'manifest.json': '{"id":"atlas-books"}', 'styles.css': 'new styles', '.hotreload': '',
      'data.json': '{"pageLayout":"single"}', 'books.json': '{"books":[]}', 'drafts/abc.json': 'draft',
      'reader/abc.json': 'reader', 'readings/abc.json': 'reading', 'pdfs/abc.json': 'pdf',
      'teaching/abc.json': 'teaching', 'recognition/abc.json': 'recognition', 'covers/abc.jpg': 'cover', 'search/abc.json': 'index',
    });
    expect(Object.fromEntries([...disk.files].filter(([path]) => path.startsWith(`${OLD}/`)))).toEqual(FORMER_DATA);
  });

  it('moves once: a later start leaves the folder alone, also after the user changed what was copied', async () => {
    const disk = folderDisk({ ...FORMER_DATA, ...OWN_RELEASE });
    await takeOverFormer(disk, '.obsidian', OWN);
    disk.files.set(`${OWN}/books.json`, '{"books":["new"]}');
    expect(await takeOverFormer(disk, '.obsidian', OWN)).toBe('none');
    expect(disk.files.get(`${OWN}/books.json`)).toBe('{"books":["new"]}');
  });

  it('never copies over books Atlas Books already keeps of its own', async () => {
    const disk = folderDisk({ ...FORMER_DATA, ...OWN_RELEASE, [`${OWN}/books.json`]: '{"books":["own"]}' });
    expect(await takeOverFormer(disk, '.obsidian', OWN)).toBe('none');
    expect(ownData(disk)).toEqual({ 'main.js': 'new code', 'manifest.json': '{"id":"atlas-books"}', 'styles.css': 'new styles', '.hotreload': '', 'books.json': '{"books":["own"]}' });
  });

  it('has nothing to move where the former plugin kept nothing, or was never there', async () => {
    const empty = folderDisk({ ...OWN_RELEASE, [`${OLD}/main.js`]: 'old code', [`${OLD}/manifest.json`]: '{}' });
    const none = folderDisk(OWN_RELEASE);
    expect([await takeOverFormer(empty, '.obsidian', OWN), await takeOverFormer(none, '.obsidian', OWN)]).toEqual(['none', 'none']);
    expect([ownData(empty), ownData(none)]).toEqual([OWN_RELEASE, OWN_RELEASE].map((files) => Object.fromEntries(Object.entries(files).map(([path, text]) => [path.slice(OWN.length + 1), text]))));
  });

  it('starts again after a copy cut short, over what the cut copy left, and moves the rest', async () => {
    const disk = folderDisk({ ...FORMER_DATA, ...OWN_RELEASE });
    disk.failCopyOf.add(`${OLD}/readings/abc.json`);
    await expect(takeOverFormer(disk, '.obsidian', OWN)).rejects.toThrow('Cannot copy');
    disk.failCopyOf.clear();
    expect(await takeOverFormer(disk, '.obsidian', OWN)).toBe('moved');
    expect(ownData(disk)).toMatchObject({ 'readings/abc.json': 'reading', 'books.json': '{"books":[]}', 'drafts/abc.json': 'draft' });
  });

  it('does nothing where Atlas Books runs from the former folder itself', async () => {
    const disk = folderDisk(FORMER_DATA);
    expect(await takeOverFormer(disk, '.obsidian', OLD)).toBe('none');
  });
});

describe('the former plugin turned on beside Atlas Books', () => {
  const appWith = (enabled: readonly string[]): App => Object.assign(new App(), { plugins: { enabledPlugins: new Set(enabled) } });

  it('is seen while it is turned on, and not while it is off or there is no plugin list', () => {
    expect([formerPluginOn(appWith([FORMER_PLUGIN_ID, 'atlas-vtt'])), formerPluginOn(appWith(['atlas-vtt'])), formerPluginOn(new App())]).toEqual([true, false, false]);
  });
});

describe('Atlas Books starting where the former plugin was', () => {
  const appOver = (disk: FormerDisk, enabled: readonly string[] = []): App => Object.assign(new App(), { vault: { adapter: disk, configDir: '.obsidian' }, plugins: { enabledPlugins: new Set(enabled) } });

  it('starts after taking over the former folder, and tells the user of the move once, on the start that moved it', async () => {
    const disk = folderDisk({ ...FORMER_DATA, ...OWN_RELEASE });
    const told: string[] = [];
    const starts = [await settleFormer(appOver(disk), OWN, (message) => told.push(message)), await settleFormer(appOver(disk), OWN, (message) => told.push(message))];
    expect([starts, told]).toEqual([[true, true], [t('former.moved')]]);
    expect(disk.files.get(`${OWN}/books.json`)).toBe('{"books":[]}');
  });

  it('does not start beside the former plugin turned on, copies nothing then, and says why', async () => {
    const disk = folderDisk({ ...FORMER_DATA, ...OWN_RELEASE });
    const told: string[] = [];
    expect(await settleFormer(appOver(disk, [FORMER_PLUGIN_ID]), OWN, (message) => told.push(message))).toBe(false);
    expect([told, ownData(disk)]).toEqual([[t('former.on')], { 'main.js': 'new code', 'manifest.json': '{"id":"atlas-books"}', 'styles.css': 'new styles', '.hotreload': '' }]);
  });

  it('does not start on books half copied: it says so, and the next start copies them whole', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const disk = folderDisk({ ...FORMER_DATA, ...OWN_RELEASE });
    disk.failCopyOf.add(`${OLD}/covers/abc.jpg`);
    const told: string[] = [];
    const first = await settleFormer(appOver(disk), OWN, (message) => told.push(message));
    disk.failCopyOf.clear();
    const second = await settleFormer(appOver(disk), OWN, (message) => told.push(message));
    expect([first, second, told]).toEqual([false, true, [t('former.failed'), t('former.moved')]]);
    expect(ownData(disk)).toMatchObject({ 'covers/abc.jpg': 'cover' });
  });
});
