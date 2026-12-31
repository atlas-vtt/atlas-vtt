import { afterEach, describe, expect, it, vi } from 'vitest';
import { CampaignFiles } from '../../src/app/campaigns/CampaignFiles';
import { CampaignService } from '../../src/app/campaigns/CampaignService';
import { MapLoader } from '../../src/app/MapLoader';
import { deviceId } from '../../src/app/plugin/deviceId';
import { recoverCutWrites } from '../../src/app/plugin/cutWrites';
import { ATLAS_VERSION, createAtlasStorage } from '../../src/app/services/MapPersistence';
import { hashText } from '../../src/app/utils/hashing';
import { createInMemoryApp, type InMemoryApp } from '../mocks/inMemoryVault';

const PATH = 'atlas-vtt/campaigns/Wildemount/campaign.json';
const campaign = (description?: string): string => JSON.stringify({ format: 1, id: 'c1', name: 'Wildemount', ...(description !== undefined && { description }) });
const OLD = campaign();
const NEW = campaign('Dwendal, 帝国 🐉');
const LATER = campaign('Xhorhas');

const vaultWith = (files: Record<string, string>): InMemoryApp => createInMemoryApp({ files });

/** The vault as this device finds it at its next start. */
function nextStart(vault: InMemoryApp): InMemoryApp {
  const next = vaultWith(Object.fromEntries(vault.files));
  for (const [key, value] of vault.localStorage) next.localStorage.set(key, value);
  return next;
}

const keptIn = (files: Map<string, string>): string[] => [...files.keys()].filter((path) => path.includes('/unfinished-writes/'));

/** Leaves `left` of the write of `text` in the file at `path`, with the copy Atlas 0.26.0 and 0.26.1 made of it right before. */
function stop(vault: InMemoryApp, text: string, left = '', path = PATH): void {
  const copies = keptIn(vault.files).length;
  vault.files.set(`atlas-vtt/.atlas-data/unfinished-writes/${deviceId(vault.app)}/${hashText(path)}.${Date.now() + copies}.txt`, `${JSON.stringify(path)}\n${text}`);
  vault.folders.add(`atlas-vtt/.atlas-data/unfinished-writes/${deviceId(vault.app)}`);
  vault.files.set(path, left);
}

/** A vault whose campaign was being given `text` when Obsidian was killed. */
function stopped(text = NEW, left = ''): InMemoryApp {
  const vault = vaultWith({ [PATH]: OLD });
  stop(vault, text, left);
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
      const next = nextStart(stopped(NEW, left));
      expect(next.files.get(PATH)).toBe(left);
      await recoverCutWrites(next.app);
      expect(next.files.get(PATH), JSON.stringify(left)).toBe(NEW);
      expect(keptIn(next.files)).toEqual([]);
    }
  }, 20_000);

  it('is finished in a folder of any name', async () => {
    const path = 'atlas-vtt/campaigns/Wild\nCoast/campaign.json';
    const vault = vaultWith({ [path]: OLD });
    stop(vault, NEW, '', path);
    const next = nextStart(vault);
    await recoverCutWrites(next.app);
    expect(next.files.get(path)).toBe(NEW);
  });

  it('is finished however long Atlas was away; the copy of a file that is gone goes after a while', async () => {
    const vault = stopped();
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
    const vault = stopped();
    const [kept] = keptIn(vault.files);
    vault.files.set(kept!, vault.files.get(kept!)!.slice(0, -10));
    vault.files.set(PATH, OLD);
    const next = nextStart(vault);
    await recoverCutWrites(next.app);
    expect(next.files.get(PATH)).toBe(OLD);
    expect(keptIn(next.files)).toEqual([]);
  });

  it('is never finished with half a copy, nor with one that is another file\'s', async () => {
    const vault = stopped();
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
    const next = nextStart(stopped());
    next.files.delete(PATH);
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() - 400 * 24 * 60 * 60_000);
    await recoverCutWrites(next.app);
    expect([...next.files.keys()]).toEqual([]);
  });

  it('waits for a file that is out of reach or held at one start', async () => {
    quiet();
    const away = nextStart(stopped());
    vi.mocked(away.app.vault.adapter.exists).mockImplementation(async (path) => path !== PATH);
    await recoverCutWrites(away.app);
    const held = nextStart(away);
    vi.mocked(held.app.vault.adapter.process).mockRejectedValue(failing('EBUSY'));
    await recoverCutWrites(held.app);
    const back = nextStart(held);
    await recoverCutWrites(back.app);
    expect(back.files.get(PATH)).toBe(NEW);
  });

  it('twice leaves the later text, also while its copy cannot be used yet', async () => {
    quiet();
    const vault = stopped();
    stop(vault, LATER);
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
      const next = nextStart(stopped());
      next.files.set(PATH, text);
      await recoverCutWrites(next.app);
      expect(next.files.get(PATH)).toBe(text);
    }
    quiet();
    const deleted = nextStart(stopped());
    deleted.files.delete(PATH);
    vi.mocked(deleted.app.vault.adapter.exists).mockResolvedValue(true);
    await recoverCutWrites(deleted.app);
    expect(deleted.files.has(PATH)).toBe(false);
  });

  it('leaves the copies of another device, and files that are no copies, alone', async () => {
    const elsewhere = stopped();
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

it('a campaign whose save was cut off is there again at the next start, with what was saved', async () => {
  const next = nextStart(stopped(campaign('Dwendal')));
  const again = CampaignFiles.open(next.app);
  await recoverCutWrites(next.app);
  await again.load();
  expect(new CampaignService(again).list()).toMatchObject([{ id: 'c1', name: 'Wildemount', description: 'Dwendal' }]);
});

it('a scene whose save was cut off opens with what was saved, whichever part of Atlas reads it first', async () => {
  const mapPath = 'maps/Cave.atlasmap';
  const scene = (name: string): string => JSON.stringify({ version: ATLAS_VERSION, state: { version: ATLAS_VERSION, mapPath, name, objects: { tokens: {} } } });
  const vault = vaultWith({ [mapPath]: scene('before') });
  stop(vault, scene('after'), '', mapPath);

  const stored = nextStart(vault);
  const storage = createAtlasStorage(stored.app, { getState: () => ({ mapPath }) });
  expect(await storage.getItem('atlas')).toMatchObject({ state: { name: 'after' } });
  expect([...stored.files.keys()]).toEqual([mapPath]);

  const loaded = nextStart(vault);
  await MapLoader.load(loaded.app, mapPath).catch(() => undefined);
  expect(loaded.files.get(mapPath)).toBe(scene('after'));
});

it('a file saved since is left alone by the copy of an earlier write, which goes', async () => {
  const vault = stopped(NEW, OLD);
  vault.files.set(PATH, LATER);
  await recoverCutWrites(vault.app);
  expect([...vault.files]).toEqual([[PATH, LATER]]);
});
