import { describe, expect, it, vi } from 'vitest';
import { parseGmMessage, type GmMessage, type SharedTableSound } from '@/app/online/protocol/index.ts';
import { AssetPublisher } from '@/app/online/gm/assets/AssetPublisher.ts';
import type { OfferAnswer, OfferedAsset } from '@/app/online/gm/assets/assetRoutes.ts';
import { ASSET_USES } from '@/app/online/gm/assets/assetUses.ts';
import { TableSoundShare, type ShareDirector } from '@/app/online/gm/sound/TableSoundShare.ts';
import { OggOpusWriter } from '@/app/sound/codec/oggOpusWriter';
import { writeOpusHead } from '@/app/sound/codec/opusFormat';
import { listOrder } from '@/app/sound/engine/soundTimeline';
import type { SoundBytes, SoundInfo, TableSound } from '@/app/sound/soundTypes';
import { EMPTY_MIX } from '@/app/soundDirector/soundMix';
import { FakeUplink } from '../fakeUplink.ts';
import { settled } from '../settled.ts';

/*
 * When players can hear what the GM started, over a home uplink of 5 Mbit/s (the model of `fakeUplink.ts`,
 * no measurement of a real network): the real share, publisher and pacing, a list of twelve tracks of
 * about 3 MB each, one player at the table. Seconds until the store holds the start of a track:
 *
 *                                              playing   next   the last
 *   whole files, the last asked for first           58.8   53.9       10.0
 *   in the order heard, the first segment alone      0.8    5.8       55.0
 *
 * and a list of 300 tracks, whose files were all read before anyone was told what plays, starts as one of twelve.
 */
const STEP_MS = 10;
const TRACKS = 12;
const FRAMES = 250 * 48_000;

/** The reads one copy takes to be cut into segments: its head and its audio. */
const READS_PER_COPY = 2;

const keyOf = (index: number): string => index.toString(16).padStart(64, 'c');

/** A stored copy of about 3 MB; each track's bytes are its own. */
function copyOf(index: number): Promise<Uint8Array<ArrayBuffer>> {
  const writer = new OggOpusWriter(writeOpusHead(2, 312));
  const packet = new Uint8Array(240).fill(index + 1);
  packet[0] = 31 << 3;
  for (let at = 0; at < FRAMES + 312; at += 960) writer.addPacket(packet);
  return writer.finish(FRAMES).arrayBuffer().then((buffer) => new Uint8Array(buffer));
}

let made: Promise<Uint8Array<ArrayBuffer>[]> | null = null;
const copies = (): Promise<Uint8Array<ArrayBuffer>[]> => (made ??= Promise.all(Array.from({ length: TRACKS }, (_, index) => copyOf(index))));

/** The store as the uplink carries it: what arrived of each asset, and when. */
class UplinkStore {
  /** When the store first held the start of an asset, by id, in ms. */
  readonly started = new Map<string, number>();
  private readonly pieces = new Map<string, { held: number; of: number }>();

  constructor(private readonly uplink: FakeUplink, private readonly now: () => number) {}

  offer(assets: readonly OfferedAsset[]): Promise<{ ok: true; value: Map<string, OfferAnswer> }> {
    for (const { id, segments } of assets) if (segments) this.pieces.set(id, { held: this.pieces.get(id)?.held ?? 0, of: segments.pieces });
    return Promise.resolve({ ok: true, value: new Map(assets.map(({ id, kind }) => [id, { answer: 'need', upload: kind === 'segments' ? 'segments' : 'single', partBytes: 8 * 1024 * 1024 } as const])) });
  }

  async putWhole(id: string, body: ArrayBuffer): Promise<{ ok: true; value: null }> {
    await this.uplink.request(body.byteLength);
    this.arrived(id);
    return { ok: true, value: null };
  }

  async putSegments(id: string, body: ArrayBuffer): Promise<{ ok: true; value: { stored: boolean; pieces: number; of: number } }> {
    await this.uplink.request(body.byteLength);
    this.arrived(id);
    const piece = this.pieces.get(id)!;
    piece.held += Buffer.from(body).toString('latin1').split('; name="').length - 1;
    return { ok: true, value: { stored: piece.held >= piece.of, pieces: piece.held, of: piece.of } };
  }

  private arrived(id: string): void {
    if (!this.started.has(id)) this.started.set(id, this.now());
  }
}

interface Table {
  /** What players were told, when, and how many reads of copies it had taken. */
  readonly states: { readonly at: number; readonly state: SharedTableSound; readonly reads: number }[];
  readonly store: UplinkStore;
  /** The tracks whose copies were read, in order. */
  readonly opened: readonly number[];
  /** Seconds until the store held the start of the list's track `index`. */
  heardAt(index: number): number;
  /** The same of the leaving mood's track `index`. */
  leftAt(index: number): number;
}

/** Starts the list at 0 and runs until every track's start is stored. */
async function startList(copies: readonly Uint8Array<ArrayBuffer>[], options: { readonly tracks?: number; readonly shuffle?: boolean; readonly until?: number; readonly art?: number; /** The tracks from this one on are of a mood that is leaving. */ readonly leaving?: number; /** A read of a copy may fail or take its time. */ readonly read?: (index: number, now: () => number) => Promise<void> } = {}): Promise<Table> {
  let now = 0;
  let ids = 0;
  const due = new Map<number, { at: number; run: () => void }>();
  const timers = { now: () => now, setTimer: (run: () => void, ms: number) => (due.set((ids += 1), { at: now + ms, run }), ids), clearTimer: (id: number) => void due.delete(id) };
  const uplink = new FakeUplink({ bitsPerSecond: 5_000_000, baseRttMs: 40, flowWindow: 256 * 1024, routerBuffer: 512 * 1024 });
  const store = new UplinkStore(uplink, () => now);
  const opened: number[] = [];
  const states: { at: number; state: SharedTableSound; reads: number }[] = [];
  let publisher: AssetPublisher | null = null;
  const send = (body: GmMessage): void => {
    const text = JSON.stringify(body);
    publisher?.sent(text, '*');
    const read = parseGmMessage(JSON.parse(text));
    if (read?.t === 'sound' && read.state.music) states.push({ at: now, state: read.state, reads: opened.length });
  };
  publisher = new AssetPublisher({
    client: store as never,
    salt: { soon: () => Promise.resolve(new Uint8Array(32).fill(3)) },
    timers,
    readFile: () => Promise.resolve(null),
    stat: () => null,
    connection: () => ({ players: 1, latencyMs: 40 }),
    connected: () => ['ana'],
    send,
    sendLive: send,
    notify: () => undefined,
    signedOutByServer: () => undefined,
  });
  const { storing } = publisher;
  const tracks = Array.from({ length: options.tracks ?? copies.length }, (_, index): SoundInfo => ({ key: keyOf(index), frames: FRAMES, gainDb: 0 }));
  const play = (of: SoundInfo[], fade = { at: 0, ms: 0 }): NonNullable<TableSound['music']> => ({ tracks: of, seed: 1, shuffle: options.shuffle ?? false, startAt: Date.now(), gainDb: 0, fade });
  const leaving = tracks.slice(options.leaving ?? tracks.length);
  const table: TableSound = { revision: 1, silenced: false, silenceFade: { at: 0, ms: 0 }, music: play(tracks.slice(0, tracks.length - leaving.length)), outgoing: leaving.length > 0 ? [play(leaving, { at: Date.now(), ms: 3000 })] : [], layers: [], outgoingLayers: [] };
  const bytesOf = (key: string): Promise<SoundBytes> => {
    const index = tracks.findIndex((track) => track.key === key);
    const copy = copies[index % copies.length]!;
    const read = async (start: number, end: number): Promise<Uint8Array<ArrayBuffer>> => {
      opened.push(index);
      await options.read?.(index, () => now);
      return copy.slice(start, end);
    };
    return Promise.resolve({ byteLength: copy.length, read });
  };
  const director = {
    isOn: true,
    snapshot: () => ({ mix: { ...EMPTY_MIX, table }, shelfRevision: 0 }),
    subscribe: () => () => undefined,
    onStateChanged: () => () => undefined,
    useTableClock: () => undefined,
    tableClockStepped: () => undefined,
    useAudience: () => undefined,
    players: { use: () => undefined, moods: () => [], sceneMoods: () => Promise.resolve([]) },
    shelf: { storedBytes: bytesOf, growingOf: () => null, infoOf: () => null, recordOfKey: () => null, recordsOf: () => [], request: () => undefined },
  } as unknown as ShareDirector;
  const share = new TableSoundShare({
    director, timers, send, sendTime: () => false,
    connected: () => ['ana'],
    copyRef: (...given) => storing.copyRef(...given),
    segmentsRef: (...given) => storing.segmentsRef(...given),
    segmentsId: (...given) => storing.segmentsId(...given),
    playOrder: (...given) => storing.playOrder(...given),
    segmentsTaken: () => storing.segmentsTaken(),
    copyState: (id) => publisher.copyState(id),
    presentedPath: () => null,
    onPresentedChange: () => () => undefined,
    loadSending: () => true,
    saveSending: () => undefined,
    uploadsBegan: () => undefined,
  });
  // The art of the scene's tokens, asked for before anything plays.
  for (let token = 0; token < (options.art ?? 0); token++) await storing.refOf(new Uint8Array(1024 * 1024).fill(token), 'image/webp', ASSET_USES.art);
  share.start();
  while (store.started.size < (options.until ?? copies.length)) {
    now += STEP_MS;
    if (now > 10 * 60_000) throw new Error('The uploads did not end.');
    for (const [id, timer] of [...due]) if (timer.at <= now && due.delete(id)) timer.run();
    uplink.step(now, STEP_MS);
    await settled();
  }
  share.stop();
  publisher.stop();
  const wireKey = (index: number): string => states.at(-1)?.state.music?.tracks[index]?.key ?? '';
  const leftKey = (index: number): string => states.at(-1)?.state.outgoing[0]?.tracks[index]?.key ?? '';
  const seconds = (key: string): number => (store.started.get(key) ?? Infinity) / 1000;
  return { states, store, opened, heardAt: (index) => seconds(wireKey(index)), leftAt: (index) => seconds(leftKey(index)) };
}

describe('what players hear of a list the GM starts', () => {
  it('goes up in the order it plays, the start of the playing track within seconds', { timeout: 60_000 }, async () => {
    const list = await startList(await copies());
    const times = Array.from({ length: TRACKS }, (_, index) => list.heardAt(index));
    console.log(`Start of each track in the store (s): ${times.map((time) => time.toFixed(1)).join(' ')}`);
    expect(times[0]).toBeLessThan(2);
    expect([...times].sort((a, b) => a - b)).toEqual(times);
  });

  it('goes up as a shuffled list is heard, not as it is written', { timeout: 60_000 }, async () => {
    const list = await startList(await copies(), { shuffle: true });
    const order = listOrder(TRACKS, 1, true, 0);
    const times = order.map((index) => list.heardAt(index));
    expect(order[0]).not.toBe(0);
    expect([...times].sort((a, b) => a - b)).toEqual(times);
  });

  it('starts for players before the art of a scene full of tokens has gone, and goes on behind it', { timeout: 60_000 }, async () => {
    const list = await startList((await copies()).slice(0, 2), { art: 8, until: 10 });
    expect(list.heardAt(0)).toBeLessThan(3);
    // Eight megabytes of art go up between the first track's start and the second's.
    expect(list.heardAt(1)).toBeGreaterThan(13);
  });

  it('tells players of a long list before its later files are read, under the keys they keep', { timeout: 60_000 }, async () => {
    const list = await startList((await copies()).slice(0, 2), { tracks: 300, until: 1 });
    expect(list.heardAt(0)).toBeLessThan(2);
    const [first, last] = [list.states[0]!, list.states.at(-1)!];
    expect(first.at).toBeLessThan(1000);
    expect(first.state.music?.tracks[0]?.asset).toBeDefined();
    expect(first.state.music?.tracks[299]?.asset).toBeUndefined();
    // A key that changed would make the list another one for a page, which then starts it anew.
    expect(last.state.music?.tracks.map((track) => track.key)).toEqual(first.state.music?.tracks.map((track) => track.key));
    expect(new Set(list.opened.slice(0, 4 * READS_PER_COPY))).toEqual(new Set([0, 1, 2, 3]));
  });

  it('waits for nothing of a mood that was stopped, whose tracks go up behind all of the new one', { timeout: 60_000 }, async () => {
    const list = await startList((await copies()).slice(0, 6), { leaving: 2 });
    expect(list.states[0]!.at).toBeLessThan(1000);
    expect(new Set(list.opened.slice(0, list.states[0]!.reads))).toEqual(new Set([0, 1]));
    const leaving = [2, 3, 4, 5].map((index) => list.leftAt(index - 2));
    expect(Math.min(...leaving)).toBeGreaterThan(list.heardAt(1));
  });

  it('tries a later track again whose copy could not be read at first', { timeout: 60_000 }, async () => {
    let refused = 0;
    const read = (index: number): Promise<void> => (index === 6 && refused++ === 0 ? Promise.reject(new Error('Not read yet.')) : Promise.resolve());
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const list = await startList((await copies()).slice(0, 8), { read });
    expect(error).toHaveBeenCalled();
    error.mockRestore();
    expect(list.heardAt(6)).toBeLessThan(60);
  });

  it('tells players of the later tracks as they are read, not only after the last', { timeout: 60_000 }, async () => {
    // Seconds for each track, on the table's own clock
    const read = async (_index: number, now: () => number): Promise<void> => {
      const until = now() + 2000;
      while (now() < until) await settled();
    };
    const list = await startList((await copies()).slice(0, 2), { tracks: 10, read, until: 2 });
    const has = (index: number) => ({ state }: Table['states'][number]): boolean => state.music?.tracks[index]?.asset !== undefined;
    const sixth = list.states.find(has(5));
    expect(sixth).toBeDefined();
    expect(has(9)(sixth!)).toBe(false);
  });
});
