import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Timers } from '../../../../../src/app/online/gm/companionTimers.ts';
import { TableConnection } from '../../../../../src/app/online/gm/TableConnection.ts';
import { TOKEN_INTERVAL_MS } from '../../../../../src/app/online/gm/TokenShare.ts';
import { LookTable } from '../../../../../src/app/online/gm/looks/LookTable.ts';
import { lookSource } from '../../../../../src/app/tokenLooks/lookSource';
import { MAX_GM_FRAME, type GmMessage } from '../../../../../src/app/online/protocol/index.ts';
import type { ResourceDefinition } from '../../../../../src/app/resources/resourceTypes';
import type { TokenEntity } from '../../../../../src/app/types';
import { lookRig, ownRing, RINGS, type LookRig } from '../lookRig.ts';
import { sceneState, shareHarness, tokenLists, type ShareHarness } from '../shareHarness.ts';

/** A socket as the relay reads one: every frame the GM's connection writes to it, measured as the relay measures it (`text.length`). */
class RelaySocket extends EventTarget {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  static last: RelaySocket | null = null;
  readyState = RelaySocket.CONNECTING;
  bufferedAmount = 0;
  readonly frames: string[] = [];

  constructor(readonly url: string) {
    super();
    RelaySocket.last = this;
  }

  send(text: string): void {
    this.frames.push(text);
  }

  close(): void {
    this.readyState = RelaySocket.CLOSING;
  }

  welcome(batch: boolean): void {
    this.readyState = RelaySocket.OPEN;
    this.dispatchEvent(new Event('open'));
    this.dispatchEvent(Object.assign(new Event('message'), { data: JSON.stringify({ v: 1, t: 'welcome', role: 'gm', players: [{ id: ANA, name: 'Ana' }], ...(batch && { batch: true }) }) }));
  }
}

const ANA = 'abcdefghijklmnopqrst';
const TOKENS = 500;
const PICTURES = 250;
const WINGS = ownRing('own-ring-wyvern', 'Wyvern wings.webp');

/** The companion's timers, run by hand. */
function handTimers(): Timers & { advance(ms: number): void } {
  let now = 0;
  let timers: { at: number; run: () => void; id: number }[] = [];
  let ids = 0;
  return {
    now: () => now,
    setTimer: (run, ms) => (timers.push({ at: now + ms, run, id: (ids += 1) }), ids),
    clearTimer: (id) => void (timers = timers.filter((timer) => timer.id !== id)),
    advance: (ms) => {
      const end = now + ms;
      for (let next = timers.filter((timer) => timer.at <= end).sort((a, b) => a.at - b.at)[0]; next !== undefined; next = timers.filter((timer) => timer.at <= end).sort((a, b) => a.at - b.at)[0]) {
        now = next.at;
        timers = timers.filter((timer) => timer !== next);
        next.run();
      }
      now = end;
    },
  };
}

/** Every frame the GM's real connection writes for these messages, through a relay that batches or one that does not. */
function framesOf(sent: readonly { readonly body: GmMessage; readonly to: string | undefined }[], batch: boolean): string[] {
  const timers = handTimers();
  const connection = new TableConnection('https://relay.example', 'abcdefghijklmnopqrstuvwxyz', 'host-secret-0123456789abcdefABCDEF', {
    status: () => undefined, welcome: () => undefined, joined: () => undefined, left: () => undefined, message: () => undefined, access: () => undefined,
  }, null, timers);
  connection.start();
  const socket = RelaySocket.last!;
  socket.welcome(batch);
  for (const { body, to } of sent) connection.send(body, to);
  timers.advance(60_000);
  connection.stop();
  return socket.frames;
}

const resources: ResourceDefinition[] = Array.from({ length: 6 }, (_, slot) => ({
  key: `r${slot}`, name: `R${slot}`, field: `r${slot}`, direction: 'drains', color: '#22c55e', visibleToPlayers: true, slot,
}));

/** A creature with a long name, every bar full of large numbers, wearing an own ring around a whole picture of its own kind, with a mask and a background. */
function creature(index: number, looked: boolean): TokenEntity {
  return {
    id: `t${index}`, kind: 'character', name: `${'Ancient Wyrm of the Hollow Mere '.repeat(7)}${index}`.slice(0, 200), x: 35 + 70 * (index % 25), y: 35 + 70 * Math.floor(index / 25),
    imagePath: `art/t${index}.webp`, ringColor: '#aa3311', showNameplate: true,
    resources: Object.fromEntries(resources.map(({ key }) => [key, { current: 123_456_789, max: 987_654_321 }])),
    ...(looked && { look: { ring: WINGS.id, art: { picture: `art/whole-${index % PICTURES}.webp`, scale: 1.6, x: 0.05, y: -0.2 }, over: { mask: 'art/mask.webp' }, background: { picture: 'art/background.webp' } } }),
  } as TokenEntity;
}

const images = new Map<string, Uint8Array<ArrayBuffer>>([
  ['maps/cave.webp', new Uint8Array([1, 2, 3])], [`${RINGS}/Wyvern wings.webp`, new Uint8Array([7, 7, 7, 1])],
  ['art/mask.webp', new Uint8Array([9, 9])], ['art/background.webp', new Uint8Array([8, 8])],
  ...Array.from({ length: TOKENS }, (_, index): [string, Uint8Array<ArrayBuffer>] => [`art/t${index}.webp`, new Uint8Array([index % 256, index >> 8, 1])]),
  ...Array.from({ length: PICTURES }, (_, index): [string, Uint8Array<ArrayBuffer>] => [`art/whole-${index}.webp`, new Uint8Array([index % 256, index >> 8, 2])]),
]);

async function shared(looked: boolean): Promise<ShareHarness> {
  const tokens = Object.fromEntries(Array.from({ length: TOKENS }, (_, index): [string, TokenEntity] => [`t${index}`, creature(index, looked)]));
  const state = sceneState({ objects: { ...sceneState().objects, tokens } });
  const table = shareHarness(state, images);
  table.settings = { ...table.settings, showNames: true };
  table.rules = { resources, conditions: [] };
  table.share.start();
  await table.set(state);
  await table.advance(1000);
  return table;
}

let rig: LookRig;
beforeEach(() => {
  rig = lookRig();
  rig.rings.set(WINGS.id, WINGS);
  vi.stubGlobal('WebSocket', RelaySocket);
});
afterEach(() => {
  rig.uninstall();
  vi.unstubAllGlobals();
});

/** A list of floors below as large as the share makes one: every token players see down there wearing a look of its own picture. */
function belowSight(): GmMessage {
  let ids = 0;
  const table = new LookTable(() => (ids += 1).toString(16).padStart(24, '0'), (picture) => (picture.kind === 'vault' ? { hash: picture.path.padEnd(64, '0').slice(-64).replace(/[^0-9a-f]/g, 'a'), size: 1, mime: 'image/webp', id: 'b'.repeat(64) } : null));
  const seen = Array.from({ length: TOKENS }, (_, index) => {
    const look = table.nameOf(lookSource.shownLook(creature(index, true)));
    return { id: index.toString(16).padStart(24, '0'), art: null, ring: '#aa3311', ...(look !== undefined && { look }) };
  });
  const { table: looks, wear } = table.tableOf(seen);
  return { t: 'below-sight', scene: 's'.repeat(24), floors: [{ lights: [], tokens: [], held: [], seen: seen.map(wear) }], ...looks } as GmMessage;
}

describe('the frames a token list with looks goes out in', () => {
  it('are never larger than the relay takes, for a list of 500 tokens with long names and full bars, its deltas, a late join and the floors below', async () => {
    const plain = await shared(false);
    const plainList = tokenLists(plain.sent).at(-1)!;
    const table = await shared(true);
    const list = tokenLists(table.sent).at(-1)!;
    // Every token moves and half change their look: a delta of the whole list.
    const moved = Object.fromEntries(Array.from({ length: TOKENS }, (_, index): [string, TokenEntity] => {
      const token = creature(index, true);
      return [token.id, { ...token, x: token.x + 1, ...(index % 2 === 0 && { look: { ...token.look, background: { colour: '#112233' } } }) }];
    }));
    await table.set(sceneState({ objects: { ...sceneState().objects, tokens: moved } }));
    await table.advance(TOKEN_INTERVAL_MS);
    table.share.resend(ANA);
    await table.advance(TOKEN_INTERVAL_MS);
    const below = belowSight();
    const sent = [...table.sent, { body: below, to: undefined }, { body: below, to: ANA }];
    expect(sent.some(({ body }) => body.t === 'delta')).toBe(true);
    // Without looks the list goes in parts already: no list was ever held to one frame.
    expect(JSON.stringify(plainList).length).toBeGreaterThan(MAX_GM_FRAME);
    expect(Object.keys(list.looks ?? {})).toHaveLength(PICTURES);
    for (const batch of [false, true]) {
      const frames = framesOf(sent, batch);
      expect(Math.max(...frames.map((frame) => frame.length))).toBeLessThanOrEqual(MAX_GM_FRAME);
    }
  });
});
