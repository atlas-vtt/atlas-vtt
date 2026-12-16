import { webcrypto } from 'node:crypto';
import { vi } from 'vitest';
import { checkNumber, DeviceChannel, linkKey } from '../../../../src/app/online/gmScreen/channel/index.ts';
import { GmScreenSession, readGmScreenRecord, readHeldMark, type CreateRoom, type GmScreenRecord, type HeldMark, type HeldStore } from '../../../../src/app/online/gmScreen/index.ts';
import { BATCH_MS } from '../../../../src/app/online/gm/sendQueue.ts';
import { TableConnection } from '../../../../src/app/online/gm/TableConnection.ts';
import type { ChannelCrypto } from '../../../../src/app/online/gmScreen/channel/channelKeys.ts';
import { CLOSE, KEEPALIVE_PING, KEEPALIVE_PONG, type DeviceMessage, type GmScreenMessage } from '../../../../src/app/online/protocol/index.ts';
import { nodeCrypto } from './channelPair.ts';
import { fakeTimers } from './fakeTimers.ts';

export const RELAY = 'https://relay.example';
export type Frame = Record<string, unknown>;

/** A WebSocket the rig plays the relay for: it records what Atlas sends and hands Atlas the relay's frames. */
export class RelaySocket extends EventTarget {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  static all: RelaySocket[] = [];
  readyState = RelaySocket.CONNECTING;
  bufferedAmount = 0;
  readonly sent: string[] = [];
  closedByGm = false;
  /** How many of `sent` the rig has handed on. */
  read = 0;

  constructor(readonly url: string) {
    super();
    RelaySocket.all.push(this);
  }

  send(text: string): void {
    this.sent.push(text);
  }

  close(): void {
    this.closedByGm = true;
    this.readyState = RelaySocket.CLOSING;
  }

  receive(frame: Frame | string): void {
    const data = typeof frame === 'string' ? frame : JSON.stringify({ v: 1, ...frame });
    this.dispatchEvent(Object.assign(new Event('message'), { data }));
  }

  welcome(players: readonly { id: string; name: string }[] = [], waiting: readonly { id: string; name: string }[] = []): void {
    this.readyState = RelaySocket.OPEN;
    this.dispatchEvent(new Event('open'));
    this.receive({ t: 'welcome', role: 'gm', players, kind: 'gm-screen', ...(waiting.length > 0 && { waiting }) });
  }

  drop(code = 1006): void {
    this.readyState = RelaySocket.CLOSED;
    this.dispatchEvent(Object.assign(new Event('close'), { code }));
  }

  /** Every JSON frame Atlas sent, in order. */
  frames(): Frame[] {
    return this.sent.filter((text) => text.startsWith('{')).map((text) => JSON.parse(text) as Frame);
  }

  framesOf(type: string): Frame[] {
    return this.frames().filter((frame) => frame.t === type);
  }

  /** The code of the room this socket reaches. */
  get room(): string {
    return /\/api\/tables\/([a-z2-7]+)\/socket$/.exec(this.url)?.[1] ?? '';
  }
}

/** A device's page as far as the channel goes: what Atlas sealed for it, opened. */
export interface Device {
  readonly id: string;
  readonly channel: DeviceChannel;
  readonly heard: GmScreenMessage[];
  /** Seals a message for Atlas and hands it to the relay. */
  say(message: DeviceMessage): Promise<boolean>;
  /** The check number the device shows while it waits as the knock `id`. */
  check(knock: string): Promise<string>;
}

const macrotask = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** How long a Web Crypto call may run before the settle waiting for it fails: well within a unit test's 5 s. */
export const CRYPTO_STUCK_MS = 2000;

/**
 * The machine's Web Crypto, every call on it counted until it settles: what the session's ports hand it and
 * what it reaches as the global `crypto` (the room's print). Sealing, opening and hashing run on the process's
 * thread pool, which a busy machine or other tests may hold for longer than any number of ticks.
 * One for every rig, so rigs built one after the other never wrap it twice.
 */
const work = (() => {
  const running = new Map<Promise<unknown>, { name: string; at: number }>();
  let started = 0;
  const subtle: SubtleCrypto = new Proxy(webcrypto.subtle as SubtleCrypto, {
    get: (target, key) => {
      const member: unknown = Reflect.get(target, key);
      if (typeof member !== 'function') return member;
      return (...args: unknown[]): unknown => {
        started += 1;
        const operation = Promise.resolve(Reflect.apply(member, target, args));
        running.set(operation, { name: `crypto.subtle.${String(key)}`, at: performance.now() });
        const done = (): void => void running.delete(operation);
        operation.then(done, done);
        return operation;
      };
    },
  });
  const global: Crypto = new Proxy(webcrypto as Crypto, {
    get: (target, key) => {
      if (key === 'subtle') return subtle;
      const member: unknown = Reflect.get(target, key);
      return typeof member === 'function' ? member.bind(target) : member;
    },
  });
  /**
   * Resolves once every call running now has settled; rejects when one has run for `CRYPTO_STUCK_MS`, naming
   * the calls still running then and counting them no longer, so the tests after it do not wait for them.
   */
  const allSettled = (): Promise<void> => new Promise((resolve, reject) => {
    const oldest = Math.min(...[...running.values()].map(({ at }) => at));
    const timer = setTimeout(() => {
      const names = [...new Set([...running.values()].map(({ name }) => name))].join(', ');
      running.clear();
      reject(new Error(`${names} has not settled after ${CRYPTO_STUCK_MS} ms`));
    }, Math.max(0, oldest + CRYPTO_STUCK_MS - performance.now()));
    void Promise.allSettled(running.keys()).then(() => {
      clearTimeout(timer);
      resolve();
    });
  });
  return {
    crypto: (): ChannelCrypto => ({ ...nodeCrypto(), subtle }),
    global,
    started: (): number => started,
    // What a finished operation lets run may start the next one
    settled: async (): Promise<void> => {
      while (running.size > 0) {
        await allSettled();
        await macrotask();
      }
    },
  };
})();

export interface Rig {
  readonly session: GmScreenSession;
  readonly timers: ReturnType<typeof fakeTimers>;
  /** Room codes Atlas asked the relay for. */
  readonly created: string[];
  readonly saved: GmScreenRecord[];
  /** This computer's own storage of when the relay last held the room, and every mark written to it. */
  readonly held: HeldStore & { readonly written: (HeldMark | null)[] };
  readonly notices: string[];
  /** The last socket Atlas opened to the room at `room` (by default any room's). */
  socket(room?: string): RelaySocket;
  /** A device's page under the link Atlas keeps now (the record's key unless given), connected as `id`. */
  device(id: string, key?: string): Promise<Device>;
  /**
   * Hands on everything Atlas and the devices sent, a send window (`BATCH_MS`) of the clock at a time, until
   * neither has said or sealed anything for `quietRounds` windows; a window ends once the crypto it started is done.
   */
  settle(quietRounds?: number): Promise<void>;
}

/** This computer's local storage of the held mark, as JSON as local storage keeps it. */
export function heldStore(): Rig['held'] {
  const written: (HeldMark | null)[] = [];
  let kept = 'null';
  return {
    written,
    read: () => readHeldMark(JSON.parse(kept)),
    write: (mark) => {
      kept = JSON.stringify(mark);
      written.push(mark);
    },
  };
}

/** A session as Atlas runs it, with the relay played by the rig; `saved` is the record it starts from, `held` this computer's storage. */
export function sessionRig(saved: GmScreenRecord | null = null, create?: CreateRoom, held: Rig['held'] = heldStore()): Rig {
  vi.stubGlobal('WebSocket', RelaySocket);
  vi.stubGlobal('crypto', work.global);
  const timers = fakeTimers();
  const created: string[] = [];
  const records: GmScreenRecord[] = [];
  const notices: string[] = [];
  const devices = new Map<string, { device: Device; outbox: unknown[] }>();
  let secrets = 0;
  const session = new GmScreenSession({
    crypto: work.crypto(),
    timers,
    origin: RELAY,
    create: create ?? ((code) => {
      created.push(code);
      secrets += 1;
      return Promise.resolve({ room: { code, secret: `room-secret-${secrets}-0123456789abcdef`, maxPlayers: 4, kind: 'gm-screen' } });
    }),
    open: (room, events, gate) => new TableConnection(RELAY, room.code, room.secret, events, gate, timers),
    save: (record) => void records.push(readGmScreenRecord(JSON.parse(JSON.stringify(record))) ?? record),
    held,
    notice: (text) => void notices.push(text),
    now: () => timers.now(),
  }, saved);
  const socket = (room?: string): RelaySocket => {
    const found = RelaySocket.all.filter((each) => room === undefined || each.room === room).at(-1);
    if (found === undefined) throw new Error('no socket');
    return found;
  };
  /** The socket of the room Atlas keeps now. */
  const current = (): RelaySocket | undefined => RelaySocket.all.filter((each) => each.room === records.at(-1)?.link.code).at(-1);
  /** Hands on what is waiting; true where anything moved. */
  const deliver = (): boolean => {
    let moved = false;
    for (const each of RelaySocket.all) {
      for (; each.read < each.sent.length; each.read += 1) {
        const text = each.sent[each.read] ?? '';
        moved = true;
        if (text === KEEPALIVE_PING) each.receive(KEEPALIVE_PONG);
        if (!text.startsWith('{')) continue;
        const frame = JSON.parse(text) as Frame;
        // The relay ends the room and closes its host's socket with the code that says so.
        if (frame.t === 'end') each.drop(CLOSE.ended);
        if (each !== current()) continue;
        const sends = frame.t === 'sends' ? (frame.sends as Frame[]) : frame.t === 'send' ? [frame] : [];
        for (const { to, body } of sends) if (typeof to === 'string') devices.get(to)?.device.channel.receive(body);
      }
    }
    for (const [id, { outbox }] of devices) {
      for (const body of outbox.splice(0)) {
        moved = true;
        current()?.receive({ t: 'game', from: id, body });
      }
    }
    return moved;
  };
  return {
    session, timers, created, saved: records, held, notices, socket,
    device: async (id, key) => {
      const crypto = work.crypto();
      const link = await linkKey(crypto, key ?? records.at(-1)?.link.key ?? '');
      if (link === null) throw new Error('no link key');
      const heard: GmScreenMessage[] = [];
      const outbox: unknown[] = [];
      const channel = new DeviceChannel(crypto, link, (body) => void outbox.push(JSON.parse(JSON.stringify(body))), { opened: () => undefined, message: (message) => void heard.push(message) });
      const device: Device = { id, channel, heard, say: (message) => channel.send(message), check: (knock) => checkNumber(crypto, link, knock) };
      devices.set(id, { device, outbox });
      return device;
    },
    settle: async (quietRounds = 6) => {
      for (let quiet = 0; quiet < quietRounds;) {
        const startedBefore = work.started();
        timers.advance(BATCH_MS);
        const moved = deliver();
        await macrotask();
        await work.settled();
        quiet = moved || work.started() !== startedBefore ? 0 : quiet + 1;
      }
    },
  };
}

/** A device id in the relay's alphabet. */
export const deviceId = (letter: string): string => letter.repeat(20);
