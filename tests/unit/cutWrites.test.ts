import { afterEach, describe, expect, it, vi } from 'vitest';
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

/** The vault as this device finds it at its next start. */
function nextStart(vault: InMemoryApp): InMemoryApp {
  const next = createInMemoryApp({ files: Object.fromEntries(vault.files) });
  for (const [key, value] of vault.localStorage) next.localStorage.set(key, value);
  return next;
}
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

afterEach(() => { vi.restoreAllMocks(); });

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 5));

describe('a write Obsidian was stopped in', () => {
  it.each([['emptied', ''], ['half written', NEW.slice(0, 20)], ['filled with nothing by the disk', '\0'.repeat(NEW.length)]])('is finished at the next start where it left the file %s', async (_, left) => {
    const vault = createInMemoryApp({ files: { [PATH]: OLD } });
    cutNextWrite(vault, left, 'killed');
    void processKept(vault.app, fileIn(vault.app), () => NEW);
    await settle();
    expect(vault.files.get(PATH)).toBe(left);

    const next = nextStart(vault);
    await recoverCutWrites(next.app);
    expect(next.files.get(PATH)).toBe(NEW);
    expect(keptIn(next.files)).toEqual([]);
  });

  it('before the file was touched leaves the file as it is, also where the copy itself was cut', async () => {
    const vault = createInMemoryApp({ files: { [PATH]: OLD } });
    void whileKept(vault.app, fileIn(vault.app), NEW, () => new Promise(() => undefined));
    await settle();
    const [kept] = keptIn(vault.files);

    // Young enough to be of a write about to begin, the copy stays; at a later start it goes.
    const whole = nextStart(vault);
    await recoverCutWrites(whole.app);
    expect(keptIn(whole.files)).toEqual([kept]);
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 5 * 60_000);
    await recoverCutWrites(whole.app);
    expect(whole.files.get(PATH)).toBe(OLD);
    expect(keptIn(whole.files)).toEqual([]);

    vault.files.set(kept!, vault.files.get(kept!)!.slice(0, -10));
    vault.files.set(PATH, '');
    const cut = nextStart(vault);
    await recoverCutWrites(cut.app);
    expect(cut.files.get(PATH)).toBe('');
    expect(keptIn(cut.files)).toEqual([]);
  });

  it('does not bring back a file deleted since', async () => {
    const vault = createInMemoryApp({ files: { [PATH]: OLD } });
    void whileKept(vault.app, fileIn(vault.app), NEW, () => new Promise(() => undefined));
    await settle();
    vault.files.delete(PATH);
    const next = nextStart(vault);
    await recoverCutWrites(next.app);
    expect(next.files.has(PATH)).toBe(false);
  });

  it('keeps the copy for another start while the file cannot be read', async () => {
    const vault = createInMemoryApp({ files: { [PATH]: OLD } });
    cutNextWrite(vault, '', 'killed');
    void processKept(vault.app, fileIn(vault.app), () => NEW);
    await settle();

    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const locked = nextStart(vault);
    vi.mocked(locked.app.vault.adapter.process).mockRejectedValue(new Error('EBUSY'));
    await recoverCutWrites(locked.app);
    const free = nextStart(locked);
    await recoverCutWrites(free.app);
    expect(free.files.get(PATH)).toBe(NEW);
  });

  it('that failed while Atlas runs leaves the file as it was, as its writer is told', async () => {
    const vault = createInMemoryApp({ files: { [PATH]: OLD } });
    cutNextWrite(vault, '', 'fails');
    await expect(processKept(vault.app, fileIn(vault.app), () => NEW)).rejects.toThrow('ENOSPC');
    expect(vault.files.get(PATH)).toBe(OLD);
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
    // Another device's change arrives while the copy is written.
    vi.mocked(vault.app.vault.adapter.write).mockImplementationOnce(async () => { vault.files.set(PATH, '{"a":2}'); });
    const add = (text: string): string => JSON.stringify({ ...(JSON.parse(text) as object), b: 1 });
    await processKept(vault.app, fileIn(vault.app), add);
    expect(vault.files.get(PATH)).toBe('{"a":2,"b":1}');
    expect(keptIn(vault.files)).toEqual([]);
  });

  it('writes a note without a copy', async () => {
    const note = 'Places/Keep.md';
    const vault = createInMemoryApp({ files: { [note]: '# Keep' } });
    await processKept(vault.app, vault.app.vault.getFileByPath(note)!, (text) => `${text} of thorns`);
    expect(vault.files.get(note)).toBe('# Keep of thorns');
    expect(vault.app.vault.adapter.write).not.toHaveBeenCalled();
  });

  it('writes nothing at all for a change that changes nothing', async () => {
    const vault = createInMemoryApp({ files: { [PATH]: OLD } });
    await processKept(vault.app, fileIn(vault.app), (text) => text);
    expect(vault.app.vault.adapter.write).not.toHaveBeenCalled();
    expect(vault.files.get(PATH)).toBe(OLD);
  });
});

describe('more than one write', () => {
  const LATER = JSON.stringify({ format: 1, id: 'c1', name: 'Wildemount', description: 'Xhorhas' });

  it('of one file each has a copy of its own, so one that ends late takes no other\'s away', async () => {
    const vault = createInMemoryApp({ files: { [PATH]: OLD } });
    let endFirst = (): void => undefined;
    const first = whileKept(vault.app, fileIn(vault.app), NEW, () => new Promise<void>((resolve) => { endFirst = resolve; }));
    await settle();
    cutNextWrite(vault, '', 'killed');
    void processKept(vault.app, fileIn(vault.app), () => LATER);
    await settle();
    endFirst();
    await first;

    const next = nextStart(vault);
    await recoverCutWrites(next.app);
    expect(next.files.get(PATH)).toBe(LATER);
  });

  it('stopped together leaves the later one\'s text', async () => {
    const vault = createInMemoryApp({ files: { [PATH]: OLD } });
    for (const text of [NEW, LATER]) void whileKept(vault.app, fileIn(vault.app), text, () => new Promise(() => undefined));
    await settle();
    vault.files.set(PATH, '');
    const next = nextStart(vault);
    await recoverCutWrites(next.app);
    expect(next.files.get(PATH)).toBe(LATER);
  });

  it('that fails on a full disk leaves the copy an earlier one needs', async () => {
    const vault = createInMemoryApp({ files: { [PATH]: OLD } });
    void whileKept(vault.app, fileIn(vault.app), NEW, () => new Promise(() => undefined));
    await settle();
    vault.files.set(PATH, '');
    const write = vi.mocked(vault.app.vault.adapter.write);
    const real = write.getMockImplementation()!;
    write.mockRejectedValue(new Error('ENOSPC'));
    await expect(processKept(vault.app, fileIn(vault.app), () => LATER)).rejects.toThrow('ENOSPC');
    write.mockImplementation(real);
    const next = nextStart(vault);
    await recoverCutWrites(next.app);
    expect(next.files.get(PATH)).toBe(NEW);
  });
});

describe('finishing a stopped write', () => {
  it('beside a write about to begin leaves it its copy', async () => {
    const vault = createInMemoryApp({ files: { [PATH]: OLD } });
    void whileKept(vault.app, fileIn(vault.app), NEW, async () => {
      await recoverCutWrites(vault.app);
      vault.files.set(PATH, '');
      return new Promise(() => undefined);
    });
    await settle();
    const next = nextStart(vault);
    await recoverCutWrites(next.app);
    expect(next.files.get(PATH)).toBe(NEW);
  });

  it('works again in one session, once the disk that kept a file cut has room', async () => {
    const vault = createInMemoryApp({ files: { [PATH]: OLD } });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await recoverCutWrites(vault.app);
    cutNextWrite(vault, '', 'fails');
    vi.mocked(vault.app.vault.adapter.process).mockRejectedValueOnce(new Error('ENOSPC'));
    await expect(processKept(vault.app, fileIn(vault.app), () => NEW)).rejects.toThrow('ENOSPC');
    expect(vault.files.get(PATH)).toBe('');
    await recoverCutWrites(vault.app);
    expect(vault.files.get(PATH)).toBe(NEW);
  });

  async function stopped(): Promise<InMemoryApp> {
    const vault = createInMemoryApp({ files: { [PATH]: OLD } });
    cutNextWrite(vault, '', 'killed');
    void processKept(vault.app, fileIn(vault.app), () => NEW);
    await settle();
    return vault;
  }

  it('never writes over a text that is whole, also one that arrives as Atlas looks, or that begins with a byte order mark', async () => {
    const other = JSON.stringify({ format: 1, id: 'c1', name: 'Wildemount', description: 'From the tablet' });
    const arriving = nextStart(await stopped());
    const process = vi.mocked(arriving.app.vault.adapter.process);
    const real = process.getMockImplementation()!;
    process.mockImplementationOnce(async (path, change) => { arriving.files.set(PATH, other); return real(path, change); });
    await recoverCutWrites(arriving.app);
    expect(arriving.files.get(PATH)).toBe(other);

    const marked = nextStart(await stopped());
    marked.files.set(PATH, `\uFEFF${other}`);
    await recoverCutWrites(marked.app);
    expect(marked.files.get(PATH)).toBe(`\uFEFF${other}`);
  });

  it('waits for a file that is out of reach at one start', async () => {
    const away = nextStart(await stopped());
    vi.mocked(away.app.vault.adapter.exists).mockImplementation(async (path) => path !== PATH);
    await recoverCutWrites(away.app);
    const back = nextStart(away);
    await recoverCutWrites(back.app);
    expect(back.files.get(PATH)).toBe(NEW);
  });

  it('leaves the copies of another device, and files that are no copies, alone', async () => {
    const elsewhere = await stopped();
    const [theirs] = keptIn(elsewhere.files);
    const here = createInMemoryApp({ files: Object.fromEntries(elsewhere.files) });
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

it('a file renamed as its copy is written is kept under its new name', async () => {
  const vault = createInMemoryApp({ files: { [PATH]: OLD } });
  const file = fileIn(vault.app);
  const moved = 'atlas-vtt/campaigns/Exandria/campaign.json';
  const write = vi.mocked(vault.app.vault.adapter.write);
  const real = write.getMockImplementation()!;
  write.mockImplementationOnce(async (path, text) => {
    await real(path, text);
    vault.files.delete(PATH);
    vault.files.set(moved, OLD);
    file.path = moved;
  });
  cutNextWrite(vault, '', 'killed');
  void processKept(vault.app, file, () => NEW);
  await settle();
  expect(vault.files.get(moved)).toBe('');
  const next = nextStart(vault);
  await recoverCutWrites(next.app);
  expect(next.files.get(moved)).toBe(NEW);
  expect(next.files.has(PATH)).toBe(false);
});

it('a campaign whose save was cut off is there again at the next start, with what was saved', async () => {
  const vault = createInMemoryApp({ files: { [PATH]: OLD } });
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

  const next = nextStart(vault);
  const storage = createAtlasStorage(next.app, { getState: () => ({ mapPath }) });
  expect(await storage.getItem('atlas')).toMatchObject({ state: { name: 'after' } });
  expect([...next.files.keys()]).toEqual([mapPath]);
  vi.unstubAllGlobals();
});
