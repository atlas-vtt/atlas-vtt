import { describe, expect, it } from 'vitest';
import { MAX_SAVED_NOTES } from '../../../../src/app/online/protocol/index.ts';
import { LinkedNoteReads, type ReadSpan } from '../../../../src/app/online/gm/book/linkedNoteReads.ts';
import type { LinkedReading, NoteLinkGate, NotePlace } from '../../../../src/app/online/gm/book/noteLinkGate.ts';
import { NoteLinks, type OwnSources } from '../../../../src/app/online/gm/book/NoteLinks.ts';
import { ASSET_RANKS, ASSET_USES, storedLast, type AssetStoring, type AssetUse } from '../../../../src/app/online/gm/assets/assetUses.ts';

const NOTES = 1_000;
/** How long the gate takes to read one note, on the test's clock. */
const READ_MS = 1;

/**
 * A vault of `NOTES` notes players may open, `N0` … `N999`, each linking the next two of a tree, read on a
 * clock of its own: each read takes `READ_MS`, and lets the main thread go only where the reader lets it.
 */
function vault(): { gate: NoteLinkGate; reads: string[]; clock: { now: number }; changed: () => void; breaks: number[] } {
  const reads: string[] = [];
  const clock = { now: 0 };
  const breaks: number[] = [];
  let listener = (): void => undefined;
  const placeOf = (target: string): NotePlace | null => (/^N\d+$/.test(target) && Number(target.slice(1)) < NOTES ? { path: `${target}.md`, heading: null } : null);
  const gate: NoteLinkGate = {
    placeOf,
    read: (place) => {
      const n = Number(place.path.slice(1, -3));
      reads.push(place.path);
      clock.now += READ_MS;
      const links = new Map([2 * n + 1, 2 * n + 2].flatMap((to) => {
        const next = placeOf(`N${to}`);
        return next === null ? [] : [[`N${to}`, next] as const];
      }));
      const reading: LinkedReading = { note: { title: `N${n}`, body: `Note ${n}` }, links, text: `Note ${n}` };
      return Promise.resolve(reading);
    },
    onChange: (next) => {
      listener = next;
      return () => undefined;
    },
  };
  return { gate, reads, clock, changed: () => listener(), breaks };
}

function readers(): { links: NoteLinks; reads: LinkedNoteReads; of: ReturnType<typeof vault> } {
  const of = vault();
  const timers = {
    now: () => of.clock.now,
    setTimer: (run: () => void): number => {
      of.breaks.push(of.clock.now);
      queueMicrotask(run);
      return 0;
    },
    clearTimer: () => undefined,
  };
  let id = 0;
  const links = new NoteLinks({ ...timers, gate: of.gate, send: () => undefined, randomId: () => (id += 1).toString(16).padStart(24, '0'), online: () => [], own: () => null, shared: () => ({}) });
  const reads = new LinkedNoteReads({ ...timers, gate: of.gate });
  reads.start();
  return { links, reads, of };
}

const sheetLinking = (target: string): OwnSources => ({ sheet: [{ source: '', targets: [[target, target]] }], items: [], found: [] });

/** A save's span: open while `open` says so, closed once `closed` settles. */
const spanOf = (open: () => boolean = () => true, closed?: Promise<void>): ReadSpan => ({ open, ...(closed && { closed }), missed: 0 });

describe('the notes saved books hold', () => {
  it('are read once for every player, however many of them a vault of a thousand linked notes leads to', async () => {
    const { links, reads, of } = readers();
    const ana = await links.reachable(links.linksFor(sheetLinking('N0')), MAX_SAVED_NOTES, (place) => reads.read(place, spanOf()));
    const ben = await links.reachable(links.linksFor(sheetLinking('N1')), MAX_SAVED_NOTES, (place) => reads.read(place, spanOf()));
    expect(ana).toHaveLength(NOTES);
    expect(ben.length).toBeLessThan(NOTES);
    expect(of.reads).toHaveLength(NOTES);
    expect(new Set(of.reads).size).toBe(NOTES);
    // Breadth first, by the ids the page is told
    expect(ana.slice(0, 3).map(({ note }) => note?.title)).toEqual(['N0', 'N1', 'N2']);
    expect(ben[0]?.id).toBe(ana[1]?.id);
  });

  it('never hold up the main thread for long: reads stop for a moment after every few milliseconds of them', async () => {
    const { links, reads, of } = readers();
    await links.reachable(links.linksFor(sheetLinking('N0')), MAX_SAVED_NOTES, (place) => reads.read(place, spanOf()));
    const stretches = [0, ...of.breaks, of.clock.now].slice(1).map((at, n, all) => at - (n === 0 ? 0 : all[n - 1]!));
    expect(of.breaks.length).toBeGreaterThan(NOTES / 20);
    expect(Math.max(...stretches)).toBeLessThanOrEqual(10 * READ_MS);
  });

  it('are read again once the gate says a link may lead elsewhere, and counted as changed', async () => {
    const { links, reads, of } = readers();
    const walk = (): Promise<unknown> => links.reachable(links.linksFor(sheetLinking('N500')), MAX_SAVED_NOTES, (place) => reads.read(place, spanOf()));
    await walk();
    expect(of.reads).toEqual(['N500.md']);
    await walk();
    expect(of.reads).toHaveLength(1);
    expect(reads.changes).toBe(0);
    of.changed();
    await walk();
    expect(of.reads).toEqual(['N500.md', 'N500.md']);
    expect(reads.changes).toBe(1);
  });

  it('are read where not read since they changed only while the save\'s span is open, each left out counted; what was read counts at once', async () => {
    const { links, reads, of } = readers();
    const walk = (span: ReadSpan): Promise<{ note: { title: string } | null }[]> => links.reachable(links.linksFor(sheetLinking('N500')), MAX_SAVED_NOTES, (place) => reads.read(place, span)) as never;
    const shut = spanOf(() => false);
    expect(await walk(shut)).toEqual([]);
    expect(shut.missed).toBe(1);
    expect(of.reads).toEqual([]);
    await walk(spanOf());
    expect((await walk(spanOf(() => false, Promise.resolve()))).map(({ note }) => note?.title)).toEqual(['N500']);
    of.changed();
    expect(await walk(spanOf(() => false))).toEqual([]);
    expect(of.reads).toEqual(['N500.md']);
  });

  it('give up a read that hangs once the save\'s span closes, and count it as left out', async () => {
    let listener = (): void => undefined;
    const gate: NoteLinkGate = { placeOf: () => null, read: () => new Promise(() => undefined), onChange: (next) => ((listener = next), () => void listener) };
    const reads = new LinkedNoteReads({ now: () => 0, setTimer: () => 0, clearTimer: () => undefined, gate });
    let close = (): void => undefined;
    const span = spanOf(() => true, new Promise((resolve) => (close = resolve)));
    const read = reads.read({ path: 'Hangs.md', heading: null }, span);
    close();
    expect(await read).toBeNull();
    expect(span.missed).toBe(1);
  });

  it('are at most as many as a saved book holds', async () => {
    const { links, reads } = readers();
    expect(await links.reachable(links.linksFor(sheetLinking('N0')), 10, (place) => reads.read(place, spanOf()))).toHaveLength(10);
  });

  it('have their files go up after everything the running table needs', async () => {
    const asked: AssetUse[] = [];
    const stored: AssetStoring = {
      refOf: (_bytes, _mime, use) => (asked.push(use), Promise.resolve(null)),
      fileRef: (_path, _mime, use) => (asked.push(use), Promise.resolve(null)),
      mapRef: () => Promise.resolve(null),
      release: () => undefined,
    };
    const last = storedLast(stored);
    await last.refOf(new Uint8Array(1), 'image/png', ASSET_USES.image);
    await last.fileRef('a.png', 'image/png', ASSET_USES.text);
    expect(asked.map(({ rank, kind }) => [rank, kind])).toEqual([[ASSET_RANKS.saved, 'image'], [ASSET_RANKS.saved, 'text']]);
    expect(Math.max(...Object.values(ASSET_RANKS))).toBe(ASSET_RANKS.saved);
  });
});
