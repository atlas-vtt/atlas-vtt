import { describe, expect, it, vi } from 'vitest';
import { UpdateWatch, type FoundUpdate, type UpdateWatchDeps, type WatchedPart } from '../../../src/app/updates/UpdateWatch';
import { PartRecord, type DeviceStorage, ATLAS_ANNOUNCED_KEY, COMPANIONS_ANNOUNCED_KEY } from '../../../src/app/updates/partRecords';

/** What a device keeps between starts of Atlas, as Obsidian's local storage holds it. */
function device(): DeviceStorage & { values: Map<string, unknown> } {
  const values = new Map<string, unknown>();
  return { values, load: (key) => values.get(key), save: (key, value) => { values.set(key, value); } };
}

const ATLAS: WatchedPart = { id: 'atlas-vtt', repository: 'atlas-vtt/atlas-vtt', installed: '0.8.0' };
const BOOKS: WatchedPart = { id: 'atlas-books', repository: 'atlas-vtt/atlas-books', installed: '0.1.3' };

/** A watch whose looks answer from `answers`, one list per look, by part id. */
function watchWith(answers: Array<Record<string, string | null>>, overrides: Partial<UpdateWatchDeps> = {}, storage = device(), parts: WatchedPart[] = [ATLAS]) {
  const queue = [...answers];
  let current: Record<string, string | null> = {};
  const readPublished = vi.fn(async (part: WatchedPart) => current[part.id] ?? null);
  const announce = vi.fn<(found: readonly FoundUpdate[], acted: () => void) => void>();
  const watch = new UpdateWatch({
    parts: () => parts,
    readPublished,
    enabled: () => true,
    online: () => true,
    announced: new PartRecord({ load: storage.load, save: storage.save }, ATLAS_ANNOUNCED_KEY, COMPANIONS_ANNOUNCED_KEY),
    announce,
    now: () => 1000,
    ...overrides,
  });
  const check = async (options?: { force?: boolean }) => { current = queue.shift() ?? {}; await watch.check(options); };
  return { watch, announce, readPublished, check, storage };
}

describe('UpdateWatch', () => {
  it('announces a newer release once while Atlas runs', async () => {
    const { watch, announce, check } = watchWith([{ 'atlas-vtt': '0.9.0' }, { 'atlas-vtt': '0.9.0' }]);
    await check();
    await check();
    expect(announce).toHaveBeenCalledOnce();
    expect(announce.mock.calls[0]![0]).toEqual([{ id: 'atlas-vtt', version: '0.9.0' }]);
    expect(watch.available()).toEqual([{ id: 'atlas-vtt', version: '0.9.0' }]);
    expect(watch.lastChecked()).toBe(1000);
  });

  it('names an update still waiting in the notice for one found later, and not one the GM acted on', async () => {
    const { announce, check } = watchWith([{ 'atlas-vtt': '0.9.0' }, { 'atlas-vtt': '0.9.0', 'atlas-books': '0.1.4' }, { 'atlas-vtt': '0.9.0', 'atlas-books': '0.1.5' }], {}, device(), [ATLAS, BOOKS]);
    await check();
    await check();
    expect(announce.mock.calls[1]![0].map(({ id }) => id)).toEqual(['atlas-vtt', 'atlas-books']);
    announce.mock.calls[1]![1]();
    await check();
    expect(announce.mock.calls[2]![0]).toEqual([{ id: 'atlas-books', version: '0.1.5' }]);
  });

  it('announces again for the next release', async () => {
    const { announce, check } = watchWith([{ 'atlas-vtt': '0.9.0' }, { 'atlas-vtt': '0.9.1' }]);
    await check();
    await check();
    expect(announce.mock.calls.map(([found]) => found[0]!.version)).toEqual(['0.9.0', '0.9.1']);
  });

  it('announces again at the next start until the GM acts on the notice, and then no more', async () => {
    const storage = device();
    const first = watchWith([{ 'atlas-vtt': '0.9.1' }], {}, storage);
    await first.check();
    expect(first.announce).toHaveBeenCalledOnce();
    const second = watchWith([{ 'atlas-vtt': '0.9.1' }], {}, storage);
    await second.check();
    expect(second.announce).toHaveBeenCalledOnce();
    second.announce.mock.calls[0]![1]();
    // Atlas keeps its key and its format: a plain version.
    expect(storage.values.get(ATLAS_ANNOUNCED_KEY)).toBe('0.9.1');
    const third = watchWith([{ 'atlas-vtt': '0.9.1' }], {}, storage);
    await third.check();
    expect(third.announce).not.toHaveBeenCalled();
    expect(third.watch.available()).toEqual([{ id: 'atlas-vtt', version: '0.9.1' }]);
  });

  it('looks up every part and gives one notice for the whole look, recorded per part', async () => {
    const { announce, check, storage } = watchWith([{ 'atlas-vtt': '0.9.0', 'atlas-books': '0.1.4' }], {}, device(), [ATLAS, BOOKS]);
    await check();
    expect(announce).toHaveBeenCalledOnce();
    expect(announce.mock.calls[0]![0]).toEqual([{ id: 'atlas-vtt', version: '0.9.0' }, { id: 'atlas-books', version: '0.1.4' }]);
    announce.mock.calls[0]![1]();
    expect(storage.values.get(COMPANIONS_ANNOUNCED_KEY)).toEqual({ 'atlas-books': '0.1.4' });
  });

  it('looks up a companion that signed in after the first look at the next one', async () => {
    const parts = [ATLAS];
    const { announce, check, readPublished } = watchWith([{ 'atlas-vtt': '0.8.0' }, { 'atlas-vtt': '0.8.0', 'atlas-books': '0.1.4' }], {}, device(), parts);
    await check();
    parts.push(BOOKS);
    await check();
    expect(readPublished.mock.calls.map(([part]) => part.id)).toEqual(['atlas-vtt', 'atlas-vtt', 'atlas-books']);
    expect(announce.mock.calls.map(([found]) => found)).toEqual([[{ id: 'atlas-books', version: '0.1.4' }]]);
  });

  it('stays silent while switched off or offline, unless asked', async () => {
    for (const overrides of [{ enabled: () => false }, { online: () => false }]) {
      const { watch, readPublished, check } = watchWith([{ 'atlas-vtt': '0.9.0' }, { 'atlas-vtt': '0.9.0' }], overrides);
      await check();
      expect(readPublished).not.toHaveBeenCalled();
      await check({ force: true });
      expect(watch.available()).toEqual([{ id: 'atlas-vtt', version: '0.9.0' }]);
    }
  });

  it('keeps what it knew of a part when its look fails or throws', async () => {
    const { watch, check } = watchWith([{ 'atlas-vtt': '0.9.0', 'atlas-books': '0.1.4' }, { 'atlas-vtt': null }], {}, device(), [ATLAS, BOOKS]);
    await check();
    await check();
    expect(watch.available().map((found) => found.id)).toEqual(['atlas-vtt', 'atlas-books']);
    const throwing = watchWith([{}], { readPublished: () => Promise.reject(new Error('offline')) });
    await expect(throwing.check()).resolves.toBeUndefined();
  });

  it('looks once while a look is under way', async () => {
    const { watch, readPublished } = watchWith([]);
    await Promise.all([watch.check(), watch.check({ force: true })]);
    expect(readPublished).toHaveBeenCalledOnce();
  });

  it('announces nothing for an equal or older release', async () => {
    const { watch, announce, check } = watchWith([{ 'atlas-vtt': '0.8.0' }, { 'atlas-vtt': '0.7.9' }]);
    await check();
    await check();
    expect(announce).not.toHaveBeenCalled();
    expect(watch.available()).toEqual([]);
  });

  it('tells listeners when a look starts and ends', async () => {
    const { watch, check } = watchWith([{ 'atlas-vtt': '0.9.0' }]);
    const seen: Array<[boolean, number]> = [];
    watch.onChange(() => seen.push([watch.isChecking(), watch.available().length]));
    await check();
    expect(seen).toEqual([[true, 0], [false, 1]]);
  });
});

describe('PartRecord', () => {
  it('keeps release versions only, only rising, and reads no garbage', () => {
    const storage = device();
    storage.values.set(COMPANIONS_ANNOUNCED_KEY, JSON.parse('{"atlas-books":"0.1.2","atlas-vtt":"9.9.9","odd":7,"beta":"1.0.0-beta.1","__proto__":"1.0.0"}'));
    storage.values.set(ATLAS_ANNOUNCED_KEY, { not: 'a version' });
    const record = new PartRecord(storage, ATLAS_ANNOUNCED_KEY, COMPANIONS_ANNOUNCED_KEY);
    expect([...record.all()]).toEqual([['atlas-books', '0.1.2'], ['__proto__', '1.0.0']]);
    record.raise('atlas-books', '0.1.1');
    record.raise('atlas-books', '0.1.3-beta.0');
    expect(record.get('atlas-books')).toBe('0.1.2');
    record.raise('atlas-vtt', '0.25.0');
    record.raise('atlas-vtt', '0.24.0');
    expect(storage.values.get(ATLAS_ANNOUNCED_KEY)).toBe('0.25.0');
    const broken = new PartRecord({ load: () => { throw new Error('denied'); }, save: () => { throw new Error('denied'); } }, ATLAS_ANNOUNCED_KEY, COMPANIONS_ANNOUNCED_KEY);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(broken.get('atlas-vtt')).toBeNull();
    expect(() => broken.raise('atlas-vtt', '1.0.0')).not.toThrow();
  });
});
