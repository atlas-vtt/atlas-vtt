import { afterEach, describe, expect, it } from 'vitest';
import { parseGmMessage } from '../../../../src/app/online/protocol/index.ts';
import { sha256Hex } from '../../../../src/app/online/gm/assetServe.ts';
import { TOKEN_INTERVAL_MS } from '../../../../src/app/online/gm/TokenShare.ts';
import { seenByPlayers } from '../../../../src/app/perception/framePerception';
import type { TokenEntity } from '../../../../src/app/types';
import type { Perception } from '../../../../src/app/vision/perception';
import { lookRig, ownRing, RINGS, type LookRig } from './lookRig.ts';
import { sceneState, shareHarness, token, tokenLists } from './shareHarness.ts';

/** A seeded generator (mulberry32), so a failing trial can be replayed by its seed. */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** What a token stays throughout a trial: shown, fogged or hidden as the trial goes, always hidden, or never seen. */
type Role = 'free' | 'hidden' | 'unseen';

interface Worn {
  readonly id: string;
  readonly role: Role;
  readonly name: string;
  readonly ringId: string;
  /** The ring's file name: what its name is made of in the vault. */
  readonly ringFile: string;
  readonly wholeArt: string | null;
  readonly ringBytes: Uint8Array<ArrayBuffer>;
  readonly artBytes: Uint8Array<ArrayBuffer>;
}

const TRIALS = 30;
const STEPS = 10;
const PERCEPTIONS: readonly Perception[] = ['seen', 'sensed', 'unseen'];

function generate(random: () => number): Worn[] {
  const word = (): string => Math.floor(random() * 2 ** 48).toString(36).padStart(10, '0');
  const bytes = (): Uint8Array<ArrayBuffer> => new Uint8Array(16 + Math.floor(random() * 64)).map(() => Math.floor(random() * 256));
  const roles: readonly Role[] = ['free', 'hidden', 'unseen'];
  return Array.from({ length: 1 + Math.floor(random() * 16) }, () => {
    const key = word();
    return {
      id: `tok_${key}`, role: roles[Math.floor(random() * roles.length)] ?? 'free', name: `Name ${key}`,
      ringId: `ring-of-${key}`, ringFile: `Ring of ${key}.webp`, wholeArt: random() < 0.5 ? `Bestiary/Whole ${key}.webp` : null,
      ringBytes: bytes(), artBytes: bytes(),
    };
  });
}

function entityOf(entry: Worn, random: () => number, hidden: boolean): TokenEntity {
  const art = entry.wholeArt === null ? {} : { art: { picture: entry.wholeArt, scale: 2, x: 0, y: -0.3 }, over: 'top' as const };
  return {
    ...token(entry.id, { x: random() * 4000, y: random() * 4000, isHidden: hidden, ringColor: random() < 0.5 ? '#aa3300' : undefined, look: { ring: entry.ringId, ...art } }),
    kind: 'character', name: entry.name,
  };
}

let rig: LookRig | null = null;

afterEach(() => rig?.uninstall());

describe('what players are sent of the looks tokens wear', () => {
  it(`never holds a vault path, a ring's id or name, nor any picture of a hidden or unseen token's look, wings past the square or not (${TRIALS} generated scenes)`, async () => {
    for (let trial = 1; trial <= TRIALS; trial += 1) {
      rig?.uninstall();
      rig = lookRig();
      const random = seeded(trial);
      const worn = generate(random);
      for (const entry of worn) rig.rings.set(entry.ringId, ownRing(entry.ringId, entry.ringFile, { span: 1 + random() * 2 }));
      const images = new Map<string, Uint8Array<ArrayBuffer>>([['maps/cave.webp', new Uint8Array([9, 9, 9])]]);
      for (const entry of worn) {
        images.set(`art/${entry.id}.webp`, new Uint8Array([1, ...entry.artBytes.slice(0, 4)]));
        images.set(`${RINGS}/${entry.ringFile}`, entry.ringBytes);
        if (entry.wholeArt !== null) images.set(entry.wholeArt, entry.artBytes);
      }
      const secretHashes = new Map(await Promise.all(worn.map(async (entry) => [entry.id, [await sha256Hex(entry.ringBytes), await sha256Hex(entry.artBytes)]] as const)));
      const scene = (): ReturnType<typeof sceneState> => {
        const tokens: Record<string, TokenEntity> = {};
        for (const entry of worn) tokens[entry.id] = entityOf(entry, random, entry.role === 'hidden' || (entry.role === 'free' && random() < 0.3));
        return sceneState({ objects: { ...sceneState().objects, tokens } });
      };
      const table = shareHarness(scene(), images);
      table.share.start();
      const visible = new Map<string, boolean>();
      for (let step = 0; step < STEPS; step += 1) {
        const next = scene();
        for (const entry of worn) visible.set(entry.id, entry.role === 'free' ? PERCEPTIONS[Math.floor(random() * 3)] === 'seen' : false);
        table.perception = (id) => (visible.get(id) === true ? 'seen' : PERCEPTIONS[1 + Math.floor(random() * 2)] ?? 'unseen');
        await table.set(next);
        await table.advance(random() < 0.5 ? TOKEN_INTERVAL_MS : 1000);
        const seen = seenByPlayers(next.objects.tokens, table.perception);
        const list = tokenLists(table.sent).at(-1);
        const named = new Set(list?.tokens.flatMap((entry) => (entry.look === undefined ? [] : [entry.look])));
        // A free token players see wears its own ring once its picture is read, which the harness does at once.
        expect(list?.tokens.filter((entry) => entry.look !== undefined).length, `trial ${trial} step ${step}: looks worn`).toBe(worn.filter((entry) => seen(entry.id)).length);
        expect(Object.keys(list?.looks ?? {}).sort(), `trial ${trial} step ${step}: the table names the list's looks alone`).toEqual([...named].sort());
        const rings = new Set(Object.values(list?.looks ?? {}).map((look) => look.ring));
        expect(Object.keys(list?.rings ?? {}).every((ring) => rings.has(ring)), `trial ${trial} step ${step}: rings no look names`).toBe(true);
      }
      const sent = table.sent.map(({ body }) => JSON.stringify(body)).join('\n');
      expect(table.sent.every(({ body }) => parseGmMessage(JSON.parse(JSON.stringify(body))) !== null), `trial ${trial}: malformed message`).toBe(true);
      for (const secret of [RINGS, 'Bestiary/', 'ring-of-', 'Ring of ']) expect(sent, `trial ${trial}: ${secret}`).not.toContain(secret);
      for (const entry of worn) {
        expect(sent, `trial ${trial}: a GM token id`).not.toContain(entry.id);
        if (entry.role === 'free') continue;
        expect(sent, `trial ${trial}: ${entry.role} token's name`).not.toContain(entry.name);
        for (const hash of secretHashes.get(entry.id) ?? []) expect(sent, `trial ${trial}: ${entry.role} token's ring or art`).not.toContain(hash);
      }
    }
  });
});
