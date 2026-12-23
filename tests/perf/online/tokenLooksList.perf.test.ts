import { afterEach, describe, expect, it } from 'vitest';
import { LookTable } from '../../../src/app/online/gm/looks/LookTable.ts';
import { sharedTokens, type PictureInputs } from '../../../src/app/online/gm/scenePicture.ts';
import { NO_TOKEN_RULES } from '../../../src/app/online/gm/tokenUI.ts';
import { deltaChanges, type AssetRef, type JsonRecord } from '../../../src/app/online/protocol/index.ts';
import type { ShownRollToken } from '../../../src/app/services/playerRollSource';
import { lookSource } from '../../../src/app/tokenLooks/lookSource';
import type { TokenLook } from '../../../src/app/tokenLooks/lookTypes';
import type { TokenEntity } from '../../../src/app/types';
import { lookRig, ownRing, type LookRig } from '../../unit/online/gm/lookRig.ts';

const TOKENS = 100;
const RUNS = 41;

const ref = (seed: number): AssetRef => ({ hash: seed.toString(16).padStart(64, 'a'), size: 40_000 + seed, mime: 'image/webp', id: seed.toString(16).padStart(64, 'b') });

/** Ten looks: four own rings (two with the whole art over them), three built-in rings, three with a background. */
const LOOKS: readonly TokenLook[] = [
  { ring: 'own-0' }, { ring: 'own-1' }, { ring: 'own-2', art: { picture: 'art/whole-2.webp', scale: 1.6, x: 0, y: -0.2 }, over: 'top' },
  { ring: 'own-3', art: { picture: 'art/whole-3.webp', scale: 1.4, x: 0.05, y: -0.1 }, over: 'top' },
  { ring: 'atlas:oak' }, { ring: 'atlas:wood' }, { ring: 'atlas:iron-slim' },
  { ring: 'atlas:oak', background: { colour: '#223344' } }, { ring: null, background: { gradient: ['#000000', '#445566'] } }, { ring: 'atlas:wood', background: { colour: '#112211' } },
];

function scene(worn: boolean, colourOf: (i: number) => string): Record<string, TokenEntity> {
  return Object.fromEntries(Array.from({ length: TOKENS }, (_, i): [string, TokenEntity] => [`t${i}`, {
    id: `t${i}`, kind: 'token', x: 70 * (i % 10), y: 70 * Math.floor(i / 10), imagePath: `art/t${i % 20}.webp`, ringColor: colourOf(i),
    ...(worn && { look: LOOKS[i % LOOKS.length] }),
  } as TokenEntity]));
}

function inputs(tokens: Record<string, TokenEntity>, table: LookTable | null): PictureInputs {
  const shown = new Map(Object.values(tokens).map((token): [string, ShownRollToken] => [token.id, { name: null, mapShowsNameplates: false, imagePath: token.imagePath, showRing: true, ringColor: token.ringColor }]));
  return {
    tokens, shown, gridSize: 70, showNames: false, mapShowsNameplates: false, claimOf: () => null, rules: NO_TOKEN_RULES, badge: () => null,
    art: (path) => ref(path.length), alias: (id) => id.slice(1).padStart(24, '0'),
    ...(table && { look: (token: TokenEntity) => {
      const shownLook = lookSource.shownLook(token);
      return { shown: shownLook, name: table.nameOf(shownLook) };
    } }),
  };
}

/** The list message as it goes out: the tokens, and the table of their looks where they wear any. */
function list(tokens: Record<string, TokenEntity>, table: LookTable | null): JsonRecord {
  const shared = sharedTokens(inputs(tokens, table));
  const worn = table === null ? { tokens: shared, table: {} } : table.share(shared);
  return JSON.parse(JSON.stringify({ t: 'tokens', scene: 's', seq: 1, tokens: worn.tokens, cell: 70, snap: null, ...worn.table })) as JsonRecord;
}

function middle(step: () => void): number {
  const times = Array.from({ length: RUNS }, () => {
    const start = performance.now();
    step();
    return performance.now() - start;
  }).sort((a, b) => a - b);
  return times[Math.floor(RUNS / 2)]!;
}

let rig: LookRig | null = null;
afterEach(() => rig?.uninstall());

/** What a list of 100 tokens wearing 10 looks costs against one wearing none, as today. Run alone (`npm run test:perf`). */
describe('the token list of 100 tokens wearing 10 looks', () => {
  it('costs little more to make, and its table goes once while a new colour sends the token alone', () => {
    rig = lookRig();
    for (let i = 0; i < 4; i++) rig.rings.set(`own-${i}`, ownRing(`own-${i}`, `Ring ${i}.webp`));
    const pictures = (picture: { kind: string; path?: string }): AssetRef | null => (picture.kind === 'vault' ? ref([...(picture.path ?? '')].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) % 1_000_003, 7)) : null);
    const red = (): string => '#aa0000';
    const today = scene(false, red);
    const worn = scene(true, red);
    let tables = 0;
    const tableOf = (): LookTable => new LookTable(() => (tables += 1).toString(16).padStart(24, '0'), pictures);
    const kept = tableOf();
    // Each list anew: tokens moved, so every token object is another.
    const moved = (tokens: Record<string, TokenEntity>): Record<string, TokenEntity> => Object.fromEntries(Object.entries(tokens).map(([id, token]) => [id, { ...token, x: token.x + 1 }]));
    const before = middle(() => list(moved(today), null));
    const after = middle(() => list(moved(worn), kept));
    const first = middle(() => list(moved(worn), tableOf()));
    const bytesToday = JSON.stringify(list(today, null)).length;
    const message = list(worn, kept);
    const bytesWorn = JSON.stringify(message).length;
    const tableBytes = JSON.stringify({ looks: message.looks, rings: message.rings }).length;
    const recoloured = list(scene(true, (i) => (i === 0 ? '#00aa00' : '#aa0000')), kept);
    const delta = deltaChanges('tokens', message, recoloured);
    console.info(`100 tokens: list ${before.toFixed(3)} ms today, ${after.toFixed(3)} ms with 10 looks (${first.toFixed(3)} ms with a new table); ${bytesToday} bytes today, ${bytesWorn} with looks (table ${tableBytes}); a new colour: ${JSON.stringify(delta).length} bytes`);
    expect(Object.keys(message.looks as object)).toHaveLength(10);
    expect(delta?.set).toBeUndefined();
    expect(after).toBeLessThan(before * 3 + 0.5);
  });
});
