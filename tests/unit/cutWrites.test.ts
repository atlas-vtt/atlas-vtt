import { describe, expect, it, vi } from 'vitest';
import { TFile, type App } from 'obsidian';
import { CampaignFiles } from '../../src/app/campaigns/CampaignFiles';
import { CampaignService } from '../../src/app/campaigns/CampaignService';
import { processKept, recoverCutWrites, whileKept } from '../../src/app/plugin/cutWrites';
import { ATLAS_VERSION, createAtlasStorage } from '../../src/app/services/MapPersistence';
import { SceneFileWriter } from '../../src/app/services/sceneFileWriter';
import { createInMemoryApp, type InMemoryApp } from '../mocks/inMemoryVault';

const PATH = 'atlas-vtt/campaigns/Wildemount/campaign.json';
const OLD = JSON.stringify({ format: 1, id: 'c1', name: 'Wildemount' });
const NEW = JSON.stringify({ format: 1, id: 'c1', name: 'Wildemount', description: 'Dwendal' });

const nextStart = (files: Map<string, string>): InMemoryApp => createInMemoryApp({ files: Object.fromEntries(files) });
const fileIn = (app: App): TFile => app.vault.getFileByPath(PATH)!;
const keptIn = (files: Map<string, string>): string[] => [...files.keys()].filter((path) => path.includes('/.atlas-data/'));

type Process = (file: TFile, change: (text: string) => string) => Promise<string>;

/** Has the vault's next write of a file empty it, leave `left` in it and then hang (Obsidian was killed) or fail (a full disk). */
function cutNextWrite(vault: InMemoryApp, left: string, ends: 'killed' | 'fails'): void {
  vi.mocked(vault.app.vault.process as Process).mockImplementationOnce(async (file, change) => {
    change(vault.files.get(file.path) ?? '');
    vault.files.set(file.path, left);
    if (ends === 'fails') throw new Error('ENOSPC');
    return new Promise<string>(() => undefined);
  });
}

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 5));

describe('a write Obsidian was stopped in', () => {
  it.each([['emptied', ''], ['half written', NEW.slice(0, 20)], ['filled with nothing by the disk', '\0'.repeat(NEW.length)]])('is finished at the next start where it left the file %s', async (_, left) => {
    const vault = createInMemoryApp({ files: { [PATH]: OLD } });
    cutNextWrite(vault, left, 'killed');
    void processKept(vault.app, fileIn(vault.app), () => NEW);
    await settle();
    expect(vault.files.get(PATH)).toBe(left);

    const next = nextStart(vault.files);
    await recoverCutWrites(next.app);
    expect(next.files.get(PATH)).toBe(NEW);
    expect(keptIn(next.files)).toEqual([]);
  });

  it('before the file was touched leaves the file as it is, also where the copy itself was cut', async () => {
    const vault = createInMemoryApp({ files: { [PATH]: OLD } });
    void whileKept(vault.app, PATH, NEW, () => new Promise(() => undefined));
    await settle();
    const [kept] = keptIn(vault.files);

    const whole = nextStart(vault.files);
    await recoverCutWrites(whole.app);
    expect(whole.files.get(PATH)).toBe(OLD);
    expect(keptIn(whole.files)).toEqual([]);

    vault.files.set(kept!, vault.files.get(kept!)!.slice(0, -10));
    vault.files.set(PATH, '');
    const cut = nextStart(vault.files);
    await recoverCutWrites(cut.app);
    expect(cut.files.get(PATH)).toBe('');
    expect(keptIn(cut.files)).toEqual([]);
  });

  it('does not bring back a file deleted since', async () => {
    const vault = createInMemoryApp({ files: { [PATH]: OLD } });
    void whileKept(vault.app, PATH, NEW, () => new Promise(() => undefined));
    await settle();
    vault.files.delete(PATH);
    const next = nextStart(vault.files);
    await recoverCutWrites(next.app);
    expect(next.files.has(PATH)).toBe(false);
  });

  it('keeps the copy for another start while the file cannot be read', async () => {
    const vault = createInMemoryApp({ files: { [PATH]: OLD } });
    cutNextWrite(vault, '', 'killed');
    void processKept(vault.app, fileIn(vault.app), () => NEW);
    await settle();

    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const locked = nextStart(vault.files);
    const read = vi.mocked(locked.app.vault.adapter.read);
    const real = read.getMockImplementation()!;
    read.mockImplementation(async (path) => { if (path === PATH) throw new Error('EBUSY'); return real(path); });
    await recoverCutWrites(locked.app);
    const free = nextStart(locked.files);
    await recoverCutWrites(free.app);
    expect(free.files.get(PATH)).toBe(NEW);
  });

  it('that failed while Atlas runs is put right at once, and still reported as failed', async () => {
    const vault = createInMemoryApp({ files: { [PATH]: OLD } });
    cutNextWrite(vault, '', 'fails');
    await expect(processKept(vault.app, fileIn(vault.app), () => NEW)).rejects.toThrow('ENOSPC');
    expect(vault.files.get(PATH)).toBe(NEW);
    expect(keptIn(vault.files)).toEqual([]);
  });

  it('never begins where the copy cannot be written', async () => {
    const vault = createInMemoryApp({ files: { [PATH]: OLD } });
    vi.mocked(vault.app.vault.adapter.write).mockRejectedValue(new Error('ENOSPC'));
    await expect(processKept(vault.app, fileIn(vault.app), () => NEW)).rejects.toThrow('ENOSPC');
    expect(vault.files.get(PATH)).toBe(OLD);
  });
});

describe('a write that ends', () => {
  it('leaves no copy behind, and applies the change to what the file holds by then', async () => {
    const vault = createInMemoryApp({ files: { [PATH]: '{"a":1}' } });
    vi.mocked(vault.app.vault.read).mockImplementationOnce(async () => {
      vault.files.set(PATH, '{"a":2}');
      return '{"a":1}';
    });
    const add = (text: string): string => JSON.stringify({ ...(JSON.parse(text) as object), b: 1 });
    await processKept(vault.app, fileIn(vault.app), add);
    expect(vault.files.get(PATH)).toBe('{"a":2,"b":1}');
    expect(keptIn(vault.files)).toEqual([]);
  });

  it('writes a note without a copy', async () => {
    const vault = createInMemoryApp({ files: { [PATH]: '# Keep' } });
    await processKept(vault.app, fileIn(vault.app), (text) => `${text} of thorns`);
    expect(vault.files.get(PATH)).toBe('# Keep of thorns');
    expect(vault.app.vault.adapter.write).not.toHaveBeenCalled();
  });

  it('writes nothing at all for a change that changes nothing', async () => {
    const vault = createInMemoryApp({ files: { [PATH]: OLD } });
    await processKept(vault.app, fileIn(vault.app), (text) => text);
    expect(vault.app.vault.adapter.write).not.toHaveBeenCalled();
    expect(vault.app.vault.process).not.toHaveBeenCalled();
  });
});

it('a campaign whose save was cut off is there again at the next start, with what was saved', async () => {
  const vault = createInMemoryApp({ files: { [PATH]: OLD } });
  const campaigns = CampaignFiles.open(vault.app);
  await campaigns.load();
  cutNextWrite(vault, '', 'killed');
  new CampaignService(campaigns).update('c1', { description: 'Dwendal' });
  await settle();
  expect(vault.files.get(PATH)).toBe('');

  const next = nextStart(vault.files);
  const again = CampaignFiles.open(next.app);
  await recoverCutWrites(next.app);
  await again.load();
  expect(new CampaignService(again).list()).toMatchObject([{ id: 'c1', name: 'Wildemount', description: 'Dwendal' }]);
});

it('a scene whose save was cut off opens with what was saved', async () => {
  vi.stubGlobal('window', globalThis);
  const mapPath = 'maps/Cave.atlasmap';
  const scene = (name: string): string => JSON.stringify({ version: ATLAS_VERSION, state: { version: ATLAS_VERSION, mapPath, name, objects: { tokens: {} } } });
  const vault = createInMemoryApp({ files: { [mapPath]: scene('before') } });
  cutNextWrite(vault, '', 'killed');
  const writer = new SceneFileWriter<string>(vault.app, () => true, (text) => text);
  writer.schedule(mapPath, scene('after'));
  void writer.flush();
  await settle();
  expect(vault.files.get(mapPath)).toBe('');

  const next = nextStart(vault.files);
  const storage = createAtlasStorage(next.app, { getState: () => ({ mapPath }) });
  expect(await storage.getItem('atlas')).toMatchObject({ state: { name: 'after' } });
  expect([...next.files.keys()]).toEqual([mapPath]);
  vi.unstubAllGlobals();
});
