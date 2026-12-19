import { describe, expect, it } from 'vitest';
import { temporaryOf, wholeFileAt, writeWhole } from '../../src/app/plugin/wholeFiles';

const PATH = 'atlas-vtt/.atlas-data/data.json';

/** A disk that stops for good at its `stopAt`-th call: a write it stops in is left half written, as a killed write leaves it. */
function disk(start: Record<string, string>, stopAt: number) {
  const files = new Map(Object.entries(start));
  let calls = 0;
  const step = (): boolean => calls++ === stopAt;
  const stopped = (): never => { throw new Error('stopped'); };
  return {
    files,
    get calls() { return calls; },
    adapter: {
      exists: async (path: string) => { if (step()) stopped(); return files.has(path); },
      write: async (path: string, text: string) => {
        if (step()) { files.set(path, text.slice(0, Math.floor(text.length / 2))); stopped(); }
        files.set(path, text);
      },
      remove: async (path: string) => { if (step()) stopped(); files.delete(path); },
      rename: async (from: string, to: string) => {
        if (step()) stopped();
        if (files.has(to)) throw new Error('Destination file already exists');
        files.set(to, files.get(from)!);
        files.delete(from);
      },
    },
  };
}

/** What the next start reads: the whole file found, or nothing. */
async function readBack(files: Map<string, string>): Promise<string | null> {
  const at = await wholeFileAt({ exists: async (path: string) => files.has(path) }, PATH);
  return at === null ? null : files.get(at)!;
}

const OLD = JSON.stringify({ written: 'before', padding: 'x'.repeat(200) });
const NEW = JSON.stringify({ written: 'after', padding: 'y'.repeat(300) });

describe('a whole write stopped at any step', () => {
  it.each([
    ['over a file', { [PATH]: OLD }, OLD],
    ['where a stopped write left the temporary file alone', { [temporaryOf(PATH)]: OLD }, OLD],
    ['where a stopped write left a half-written text beside the file', { [PATH]: OLD, [temporaryOf(PATH)]: NEW.slice(0, 40) }, OLD],
  ])('%s leaves the text before or the text written, whole', async (_, start, before) => {
    const full = disk(start, Infinity);
    await writeWhole(full.adapter, PATH, NEW);
    for (let stopAt = 0; stopAt < full.calls; stopAt++) {
      const cut = disk(start, stopAt);
      await writeWhole(cut.adapter, PATH, NEW).catch(() => undefined);
      expect([before, NEW], `stopped at call ${stopAt}`).toContain(await readBack(cut.files));
    }
    expect(await readBack(full.files)).toBe(NEW);
    expect([...full.files.keys()]).toEqual([PATH]);
  });

  it('where there was no file, leaves the text written whole, nothing, or a cut text that reads as no JSON', async () => {
    const full = disk({}, Infinity);
    await writeWhole(full.adapter, PATH, NEW);
    for (let stopAt = 0; stopAt < full.calls; stopAt++) {
      const cut = disk({}, stopAt);
      await writeWhole(cut.adapter, PATH, NEW).catch(() => undefined);
      const text = await readBack(cut.files);
      if (text === null || text === NEW) continue;
      expect(() => JSON.parse(text), `stopped at call ${stopAt}`).toThrow();
    }
  });
});
