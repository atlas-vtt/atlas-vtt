import { afterEach, describe, expect, it, vi } from 'vitest';
import { TFile, type App } from 'obsidian';
import { CampaignFiles } from '../../src/app/campaigns/CampaignFiles';
import { CampaignService } from '../../src/app/campaigns/CampaignService';
import { MapLoader } from '../../src/app/MapLoader';
import { createKept, processKept, recoverCutWrites } from '../../src/app/plugin/cutWrites';
import { ATLAS_VERSION, createAtlasStorage } from '../../src/app/services/MapPersistence';
import { SceneFileWriter } from '../../src/app/services/sceneFileWriter';
import { desktopFs, onDesktop } from '../helpers/desktopVault';
import { createInMemoryApp, type InMemoryApp } from '../mocks/inMemoryVault';

const PATH = 'atlas-vtt/campaigns/Wildemount/campaign.json';
const campaign = (description?: string): string => JSON.stringify({ format: 1, id: 'c1', name: 'Wildemount', ...(description !== undefined && { description }) });
const OLD = campaign();
const NEW = campaign('Dwendal, 帝国 🐉');
const LATER = campaign('Xhorhas');

const vaultWith = (files: Record<string, string>): InMemoryApp => onDesktop(createInMemoryApp({ files }));

/** The vault as this device finds it at its next start. */
function nextStart(vault: InMemoryApp): InMemoryApp {
  const next = vaultWith(Object.fromEntries(vault.files));
  for (const [key, value] of vault.localStorage) next.localStorage.set(key, value);
  return next;
}

const fileIn = (app: App, path = PATH): TFile => app.vault.getFileByPath(path)!;
const keptIn = (files: Map<string, string>): string[] => [...files.keys()].filter((path) => path.includes('/unfinished-writes/'));

type Process = (file: TFile, change: (text: string) => string) => Promise<string>;

/** Has the vault's next write of a file empty it, leave `left` in it and then hang (Obsidian was killed) or fail. */
function cutNextWrite(vault: InMemoryApp, left: string, ends: 'killed' | 'fails'): void {
  vi.mocked(vault.app.vault.process as Process).mockImplementationOnce(async (file, change) => {
    change(vault.files.get(file.path) ?? '');
    vault.files.set(file.path, left);
    if (ends === 'fails') throw failing('EIO');
    return new Promise<string>(() => undefined);
  });
}

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 5));

/** A vault whose campaign was being given `text` when Obsidian was killed. */
async function stopped(text = NEW, left = ''): Promise<InMemoryApp> {
  const vault = vaultWith({ [PATH]: OLD });
  cutNextWrite(vault, left, 'killed');
  void processKept(vault.app, fileIn(vault.app), () => text);
  await settle();
  return vault;
}

const quiet = (): void => { vi.spyOn(console, 'error').mockImplementation(() => undefined); };
const failing = (code: string): Error => Object.assign(new Error(code), { code });

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('a write Obsidian was stopped in', () => {
  const bytes = new TextEncoder().encode(NEW);
  const cutAt = (length: number): string => new TextDecoder().decode(bytes.slice(0, length));

  it('is finished at the next start wherever it was cut, also within a character or filled up with zeros', async () => {
    const lefts = [...bytes.keys()].flatMap((length) => [cutAt(length), cutAt(length) + '\0'.repeat(bytes.length - length)]);
    for (const left of [...lefts, `${NEW}\0\0`]) {
      const next = nextStart(await stopped(NEW, left));
      expect(next.files.get(PATH)).toBe(left);
      await recoverCutWrites(next.app);
      expect(next.files.get(PATH), JSON.stringify(left)).toBe(NEW);
      expect(keptIn(next.files)).toEqual([]);
    }
  }, 20_000);

  it('is finished in a folder of any name', async () => {
    const path = 'atlas-vtt/campaigns/Wild\nCoast/campaign.json';
    const vault = vaultWith({ [path]: OLD });
    cutNextWrite(vault, '', 'killed');
    void processKept(vault.app, fileIn(vault.app, path), () => NEW);
    await settle();
    const next = nextStart(vault);
    await recoverCutWrites(next.app);
    expect(next.files.get(path)).toBe(NEW);
  });

  it('is finished however long Atlas was away; the copy of a file that is gone goes after a while', async () => {
    const vault = await stopped();
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 400 * 24 * 60 * 60_000);
    const back = nextStart(vault);
    await recoverCutWrites(back.app);
    expect(back.files.get(PATH)).toBe(NEW);
    const deleted = nextStart(vault);
    deleted.files.delete(PATH);
    await recoverCutWrites(deleted.app);
    expect([...deleted.files.keys()]).toEqual([]);
  });

  it('that wrote only part of its copy never touched the file', async () => {
    const vault = await stopped();
    const [kept] = keptIn(vault.files);
    vault.files.set(kept!, vault.files.get(kept!)!.slice(0, -10));
    vault.files.set(PATH, OLD);
    const next = nextStart(vault);
    await recoverCutWrites(next.app);
    expect(next.files.get(PATH)).toBe(OLD);
    expect(keptIn(next.files)).toEqual([]);
  });

  it('is never finished with half a copy, nor with one that is another file\'s', async () => {
    const vault = await stopped();
    const [kept] = keptIn(vault.files);
    const whole = vault.files.get(kept!)!;
    const elsewhere = `${JSON.stringify('maps/Cave.atlasmap')}\n${NEW}`;
    for (const copy of [whole.slice(0, -10), elsewhere]) {
      const next = nextStart(vault);
      next.files.set(kept!, copy);
      next.files.set('maps/Cave.atlasmap', '');
      await recoverCutWrites(next.app);
      expect([next.files.get(PATH), next.files.get('maps/Cave.atlasmap'), keptIn(next.files)]).toEqual(['', '', []]);
    }
  });

  it('whose file is gone is given up also where the clock was set far back', async () => {
    const next = nextStart(await stopped());
    next.files.delete(PATH);
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() - 400 * 24 * 60 * 60_000);
    await recoverCutWrites(next.app);
    expect([...next.files.keys()]).toEqual([]);
  });

  it('waits for a file that is out of reach or held at one start', async () => {
    quiet();
    const away = nextStart(await stopped());
    vi.mocked(away.app.vault.adapter.exists).mockImplementation(async (path) => path !== PATH);
    await recoverCutWrites(away.app);
    const held = nextStart(away);
    vi.mocked(held.app.vault.adapter.process).mockRejectedValue(failing('EBUSY'));
    await recoverCutWrites(held.app);
    const back = nextStart(held);
    await recoverCutWrites(back.app);
    expect(back.files.get(PATH)).toBe(NEW);
  });

  it('twice leaves the later text, also while its copy cannot be used yet, or the clock was set back', async () => {
    quiet();
    const vault = await stopped();
    const now = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(now - 2 * 60 * 60_000);
    cutNextWrite(vault, '', 'killed');
    void processKept(vault.app, fileIn(vault.app), () => LATER);
    await settle();
    expect(keptIn(vault.files)).toHaveLength(2);
    const next = nextStart(vault);
    vi.mocked(next.app.vault.adapter.process).mockRejectedValueOnce(failing('EBUSY'));
    await recoverCutWrites(next.app);
    expect(next.files.get(PATH)).toBe('');
    await recoverCutWrites(next.app);
    expect(next.files.get(PATH)).toBe(LATER);
    expect(keptIn(next.files)).toEqual([]);
  });

  it('is never finished over a text that is someone\'s, however broken, nor in a file deleted since', async () => {
    const other = campaign('From the tablet');
    for (const text of [other, `\uFEFF${other}`, `<<<<<<< mine\n${OLD}\n=======\n${other}\n>>>>>>> theirs`]) {
      const next = nextStart(await stopped());
      next.files.set(PATH, text);
      await recoverCutWrites(next.app);
      expect(next.files.get(PATH)).toBe(text);
    }
    quiet();
    const deleted = nextStart(await stopped());
    deleted.files.delete(PATH);
    vi.mocked(deleted.app.vault.adapter.exists).mockResolvedValue(true);
    await recoverCutWrites(deleted.app);
    expect(deleted.files.has(PATH)).toBe(false);
  });

  it('leaves the copies of another device, and files that are no copies, alone', async () => {
    const elsewhere = await stopped();
    const [theirs] = keptIn(elsewhere.files);
    const here = vaultWith(Object.fromEntries(elsewhere.files));
    await recoverCutWrites(here.app);
    expect(here.files.get(PATH)).toBe('');
    expect(here.files.has(theirs!)).toBe(true);

    const own = nextStart(elsewhere);
    const stray = `${theirs!.slice(0, theirs!.lastIndexOf('/'))}/notes.txt`;
    own.files.set(stray, 'mine');
    await recoverCutWrites(own.app);
    expect(own.files.get(stray)).toBe('mine');
  });
});

describe('the copy of a write', () => {
  it('is of the very text the file gets, made as Obsidian writes it and gone after', async () => {
    const vault = vaultWith({ [PATH]: '{"a":1}' });
    const add = (text: string): string => JSON.stringify({ ...(JSON.parse(text) as object), b: 1 });
    vi.mocked(vault.app.vault.process as Process).mockImplementationOnce(async (file, change) => {
      // Another write had its turn first.
      vault.files.set(file.path, '{"a":2}');
      const text = change('{"a":2}');
      expect(keptIn(vault.files).map((kept) => vault.files.get(kept))).toEqual([`${JSON.stringify(PATH)}\n{"a":2,"b":1}`]);
      vault.files.set(file.path, text);
      return text;
    });
    await processKept(vault.app, fileIn(vault.app), add);
    expect(vault.files.get(PATH)).toBe('{"a":2,"b":1}');
    expect(keptIn(vault.files)).toEqual([]);
  });

  it('is not made for a text that stays, a note, or where files cannot be written at once', async () => {
    const note = 'Places/Keep.md';
    const vault = vaultWith({ [PATH]: OLD, [note]: '# Keep' });
    desktopFs.writeFileSync.mockClear();
    await processKept(vault.app, fileIn(vault.app), (text) => text);
    await processKept(vault.app, fileIn(vault.app, note), (text) => `${text} of thorns`);
    const phone = createInMemoryApp({ files: { [PATH]: OLD } });
    await processKept(phone.app, fileIn(phone.app), () => NEW);
    await createKept(phone.app, 'maps/New.atlasmap', '{}');
    expect(desktopFs.writeFileSync).not.toHaveBeenCalled();
    expect([vault.files.get(note), phone.files.get(PATH), phone.files.get('maps/New.atlasmap')]).toEqual(['# Keep of thorns', NEW, '{}']);
  });

  it('that cannot be written stops no save', async () => {
    quiet();
    const vault = vaultWith({ [PATH]: OLD });
    for (const [code, text] of [['ENOSPC', NEW], ['EACCES', LATER]] as const) {
      desktopFs.writeFileSync.mockImplementationOnce(() => { throw failing(code); });
      await processKept(vault.app, fileIn(vault.app), () => text);
      expect(vault.files.get(PATH)).toBe(text);
    }
  });

  it('makes its folder where there is none', async () => {
    const vault = vaultWith({ [PATH]: OLD });
    desktopFs.mkdirSync.mockClear();
    desktopFs.writeFileSync.mockImplementationOnce(() => { throw failing('ENOENT'); });
    await processKept(vault.app, fileIn(vault.app), () => NEW);
    expect(desktopFs.mkdirSync).toHaveBeenCalledTimes(1);
    expect([vault.files.get(PATH), keptIn(vault.files)]).toEqual([NEW, []]);
  });
});

describe('a write that fails', () => {
  it('leaves its text for the next look, in the same session too', async () => {
    const vault = vaultWith({ [PATH]: OLD });
    cutNextWrite(vault, '', 'fails');
    await expect(processKept(vault.app, fileIn(vault.app), () => NEW)).rejects.toThrow('EIO');
    await recoverCutWrites(vault.app);
    expect(vault.files.get(PATH)).toBe(NEW);
    expect(keptIn(vault.files)).toEqual([]);
  });

  it('before it touched the file changes nothing', async () => {
    const vault = vaultWith({ [PATH]: OLD });
    vi.mocked(vault.app.vault.process as Process).mockImplementationOnce(async (_file, change) => {
      change(OLD);
      throw failing('EBUSY');
    });
    await expect(processKept(vault.app, fileIn(vault.app), () => NEW)).rejects.toThrow('EBUSY');
    await recoverCutWrites(vault.app);
    expect([...vault.files]).toEqual([[PATH, OLD]]);
  });

  it('to change a text it cannot read never began, and keeps nothing from mending the file', async () => {
    const vault = nextStart(await stopped());
    await expect(processKept(vault.app, fileIn(vault.app), (text) => JSON.stringify(JSON.parse(text)))).rejects.toThrow(SyntaxError);
    await recoverCutWrites(vault.app);
    expect(vault.files.get(PATH)).toBe(NEW);
  });

  it('has no say any more once the file was written again', async () => {
    const vault = vaultWith({ [PATH]: OLD });
    cutNextWrite(vault, OLD, 'fails');
    await expect(processKept(vault.app, fileIn(vault.app), () => LATER)).rejects.toThrow('EIO');
    expect(keptIn(vault.files)).toHaveLength(1);
    await processKept(vault.app, fileIn(vault.app), () => NEW);
    expect([...vault.files]).toEqual([[PATH, NEW]]);
  });

  it('has no say any more either once the file turns out to hold its text', async () => {
    const vault = vaultWith({ [PATH]: OLD });
    cutNextWrite(vault, NEW, 'fails');
    await expect(processKept(vault.app, fileIn(vault.app), () => NEW)).rejects.toThrow('EIO');
    await processKept(vault.app, fileIn(vault.app), () => NEW);
    expect([...vault.files]).toEqual([[PATH, NEW]]);
    // Left cut, the same unchanged text is nothing the copy may go for.
    cutNextWrite(vault, '', 'fails');
    await expect(processKept(vault.app, fileIn(vault.app), () => LATER)).rejects.toThrow('EIO');
    await processKept(vault.app, fileIn(vault.app), (text) => text);
    await recoverCutWrites(vault.app);
    expect(vault.files.get(PATH)).toBe(LATER);
  });

  it('keeps its say while Obsidian no longer waits for it, though the file is found whole', async () => {
    const vault = vaultWith({ [PATH]: OLD });
    vi.mocked(vault.app.vault.process as Process).mockImplementationOnce(async (_file, change) => {
      change(OLD);
      throw new Error('File system operation timed out.');
    });
    await expect(processKept(vault.app, fileIn(vault.app), () => NEW)).rejects.toThrow('timed out');
    await processKept(vault.app, fileIn(vault.app), () => OLD);
    // Now the write comes after all, and Obsidian is killed in it.
    vault.files.set(PATH, '');
    const next = nextStart(vault);
    await recoverCutWrites(next.app);
    expect(next.files.get(PATH)).toBe(NEW);
  });

  it('is not mended by a look that began before Obsidian stopped waiting for the next write', async () => {
    const vault = vaultWith({ [PATH]: OLD });
    cutNextWrite(vault, '', 'fails');
    await expect(processKept(vault.app, fileIn(vault.app), () => LATER)).rejects.toThrow('EIO');
    const exists = vi.mocked(vault.app.vault.adapter.exists);
    const real = exists.getMockImplementation()!;
    exists.mockImplementation(async (path) => {
      if (path === PATH) {
        exists.mockImplementation(real);
        vi.mocked(vault.app.vault.process as Process).mockImplementationOnce(async (file, change) => {
          change(OLD);
          vault.files.set(file.path, '');
          throw new Error('File system operation timed out.');
        });
        await processKept(vault.app, fileIn(vault.app), () => NEW).catch(() => undefined);
      }
      return real(path);
    });
    await recoverCutWrites(vault.app);
    expect(vault.files.get(PATH)).toBe('');
    vi.resetModules();
    const { recoverCutWrites: atNextStart } = await import('../../src/app/plugin/cutWrites');
    const next = nextStart(vault);
    await atNextStart(next.app);
    expect(next.files.get(PATH)).toBe(NEW);
  });

  it('or ends needs nothing the vault does not offer everywhere, so no save fails for the sake of its copy', async () => {
    quiet();
    for (const { app, files } of [createInMemoryApp({ files: { [PATH]: OLD } }), vaultWith({ [PATH]: OLD })]) {
      Object.assign(app, { loadLocalStorage: undefined, saveLocalStorage: undefined });
      await processKept(app, fileIn(app), () => NEW);
      await createKept(app, 'maps/New.atlasmap', '{}');
      expect([files.get(PATH), files.get('maps/New.atlasmap')]).toEqual([NEW, '{}']);
    }
  });

  it('before one Obsidian no longer waits for does not mend its file, with a copy of its own or without', async () => {
    for (const room of [true, false]) {
      const vault = vaultWith({ [PATH]: OLD });
      cutNextWrite(vault, OLD, 'fails');
      await expect(processKept(vault.app, fileIn(vault.app), () => LATER)).rejects.toThrow('EIO');
      if (!room) desktopFs.statfsSync.mockReturnValueOnce({ bavail: 0, bsize: 4096, files: 0, ffree: 0 });
      vi.mocked(vault.app.vault.process as Process).mockImplementationOnce(async (file, change) => {
        change(OLD);
        vault.files.set(file.path, '');
        throw new Error('File system operation timed out.');
      });
      await expect(processKept(vault.app, fileIn(vault.app), () => NEW)).rejects.toThrow('timed out');
      await recoverCutWrites(vault.app);
      expect(vault.files.get(PATH)).toBe('');
      expect(keptIn(vault.files)).toHaveLength(1);
    }
  });

  it.each([
    ['bytes', { bavail: 10_000, bsize: 4096, files: 1e6, ffree: 1e6 }],
    ['files', { bavail: 1e9, bsize: 4096, files: 1e6, ffree: 1 }],
  ])('for want of %s fails without a copy that took them', async (_, disk) => {
    const vault = vaultWith({ [PATH]: OLD });
    desktopFs.writeFileSync.mockClear();
    desktopFs.statfsSync.mockReturnValue(disk);
    await processKept(vault.app, fileIn(vault.app), () => NEW);
    await createKept(vault.app, 'maps/New.atlasmap', '{}');
    desktopFs.statfsSync.mockReturnValue({ bavail: 1e9, bsize: 4096, files: 0, ffree: 0 });
    expect(desktopFs.writeFileSync).not.toHaveBeenCalled();
    expect([vault.files.get(PATH), vault.files.get('maps/New.atlasmap')]).toEqual([NEW, '{}']);
  });

  it('because Obsidian no longer waits for it is left alone until the next start, as it may still go on', async () => {
    const vault = vaultWith({ [PATH]: OLD });
    vi.mocked(vault.app.vault.process as Process).mockImplementationOnce(async (file, change) => {
      change(OLD);
      vault.files.set(file.path, '');
      throw new Error('File system operation timed out.');
    });
    await expect(processKept(vault.app, fileIn(vault.app), () => NEW)).rejects.toThrow('timed out');
    await recoverCutWrites(vault.app);
    expect(vault.files.get(PATH)).toBe('');
    expect(keptIn(vault.files)).toHaveLength(1);

    // Another start is another run of Atlas, which knows of no write under way.
    vi.resetModules();
    const { recoverCutWrites: atNextStart } = await import('../../src/app/plugin/cutWrites');
    const next = nextStart(vault);
    await atNextStart(next.app);
    expect(next.files.get(PATH)).toBe(NEW);
  });
});

describe('a new file', () => {
  const CREATED = 'atlas-vtt/campaigns/Exandria/campaign.json';

  it('whose first write was stopped gets its text at the next start', async () => {
    const vault = vaultWith({});
    vi.mocked(vault.app.vault.create).mockImplementationOnce(async (path) => {
      vault.files.set(path, '');
      return new Promise<TFile>(() => undefined);
    });
    void createKept(vault.app, CREATED, NEW);
    await settle();
    const next = nextStart(vault);
    await recoverCutWrites(next.app);
    expect(next.files.get(CREATED)).toBe(NEW);
  });

  it('leaves no copy behind, nor where its path is taken, and never fills the file there', async () => {
    const vault = vaultWith({ [CREATED]: '' });
    desktopFs.writeFileSync.mockClear();
    await expect(createKept(vault.app, CREATED, NEW)).rejects.toThrow('already exists');
    expect(desktopFs.writeFileSync).not.toHaveBeenCalled();
    // On the disk, and not known to the vault yet.
    vi.mocked(vault.app.vault.getAbstractFileByPath).mockReturnValueOnce(null);
    await expect(createKept(vault.app, CREATED, NEW)).rejects.toThrow('already exists');
    expect(keptIn(vault.files)).toEqual([]);
    await createKept(vault.app, PATH, NEW);
    expect([vault.files.get(CREATED), vault.files.get(PATH), keptIn(vault.files)]).toEqual(['', NEW, []]);
  });
});

it('a campaign whose save was cut off is there again at the next start, with what was saved', async () => {
  const vault = vaultWith({ [PATH]: OLD });
  const campaigns = CampaignFiles.open(vault.app);
  await campaigns.load();
  cutNextWrite(vault, '', 'killed');
  new CampaignService(campaigns).update('c1', { description: 'Dwendal' });
  await settle();
  expect(vault.files.get(PATH)).toBe('');

  const next = nextStart(vault);
  const again = CampaignFiles.open(next.app);
  await recoverCutWrites(next.app);
  await again.load();
  expect(new CampaignService(again).list()).toMatchObject([{ id: 'c1', name: 'Wildemount', description: 'Dwendal' }]);
});

it('a scene whose save was cut off opens with what was saved, whichever part of Atlas reads it first', async () => {
  const mapPath = 'maps/Cave.atlasmap';
  const scene = (name: string): string => JSON.stringify({ version: ATLAS_VERSION, state: { version: ATLAS_VERSION, mapPath, name, objects: { tokens: {} } } });
  const vault = vaultWith({ [mapPath]: scene('before') });
  cutNextWrite(vault, '', 'killed');
  const writer = new SceneFileWriter<string>(vault.app, () => true, (text) => text);
  writer.schedule(mapPath, scene('after'));
  void writer.flush();
  await settle();
  expect(vault.files.get(mapPath)).toBe('');

  const stored = nextStart(vault);
  const storage = createAtlasStorage(stored.app, { getState: () => ({ mapPath }) });
  expect(await storage.getItem('atlas')).toMatchObject({ state: { name: 'after' } });
  expect([...stored.files.keys()]).toEqual([mapPath]);

  const loaded = nextStart(vault);
  await MapLoader.load(loaded.app, mapPath).catch(() => undefined);
  expect(loaded.files.get(mapPath)).toBe(scene('after'));
});
