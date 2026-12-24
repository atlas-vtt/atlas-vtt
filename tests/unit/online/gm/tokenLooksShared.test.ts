import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { GmMessage } from '../../../../src/app/online/protocol/index.ts';
import { sha256Hex } from '../../../../src/app/online/gm/assetServe.ts';
import { TOKEN_INTERVAL_MS } from '../../../../src/app/online/gm/TokenShare.ts';
import type { AssetStoring } from '../../../../src/app/online/gm/assets/assetUses.ts';
import type { TokenEntity } from '../../../../src/app/types';
import { fakeStoring, storedRef } from './fakeStoring.ts';
import { lookRig, ownRing, RINGS, type LookRig } from './lookRig.ts';
import { sceneState, shareHarness, token, tokenLists, type ShareHarness } from './shareHarness.ts';

const WINGS_BYTES = new Uint8Array([7, 7, 7, 1]);
const WINGS = ownRing('own-ring-wyvern', 'Wyvern wings.webp');
const IMAGES = new Map([
  ['maps/cave.webp', new Uint8Array([1, 2, 3])],
  ['art/a.webp', new Uint8Array([4, 5, 6])],
  ['art/b.webp', new Uint8Array([7, 8, 9])],
  ['art/c.webp', new Uint8Array([3, 2, 1])],
  [`${RINGS}/Wyvern wings.webp`, WINGS_BYTES],
]);

const withTokens = (...tokens: TokenEntity[]): ReturnType<typeof sceneState> =>
  sceneState({ objects: { ...sceneState().objects, tokens: Object.fromEntries(tokens.map((entry) => [entry.id, entry])) } });

const WORN = [token('a', { look: { ring: WINGS.id }, ringColor: '#ff0000' }), token('b', { look: { ring: 'atlas:oak' } }), token('c')];

async function started(initial = withTokens(...WORN), stored?: AssetStoring): Promise<ShareHarness> {
  const table = shareHarness(initial, IMAGES, undefined, undefined, stored);
  table.share.start();
  await table.set(initial);
  await table.advance(TOKEN_INTERVAL_MS);
  return table;
}

const lastList = (table: ShareHarness): ReturnType<typeof tokenLists>[number] => {
  const list = tokenLists(table.sent).at(-1);
  if (list === undefined) throw new Error('no token list was sent');
  return list;
};

let rig: LookRig;

beforeEach(() => {
  rig = lookRig();
  rig.rings.set(WINGS.id, WINGS);
});

afterEach(() => rig.uninstall());

describe('the looks players are sent with the token list', () => {
  it('go with the list, each once, and a token without one goes as it always did', async () => {
    const table = await started();
    const list = lastList(table);
    // In the scene's order: all lie on one layer.
    const [a, b, c] = list.tokens;
    expect(c?.look).toBeUndefined();
    expect(c?.ring?.colour).toBe('#ffffff');
    expect(a?.ring?.colour).toBe('#ff0000');
    expect(list.looks?.[b?.look ?? '']).toEqual({ ring: 'atlas:oak' });
    const wings = list.looks?.[a?.look ?? ''];
    expect(list.rings?.[wings?.ring ?? '']?.picture).toEqual(await storedRef(WINGS_BYTES, 'image/webp'));
    expect(Object.keys(list.looks ?? {})).toHaveLength(2);
    const sent = JSON.stringify(table.sent);
    for (const secret of [RINGS, 'Wyvern', WINGS.id]) expect(sent).not.toContain(secret);
  });

  it('send nothing new for a token that wears no look: the list is as an older GM sends it', async () => {
    const table = await started(withTokens(token('a'), token('b', { showRing: false })));
    const list = lastList(table);
    expect('looks' in list || 'rings' in list || list.tokens.some((entry) => 'look' in entry)).toBe(false);
  });

  it('change only the token for a new colour', async () => {
    const table = await started();
    const before = table.sent.length;
    await table.set(withTokens(token('a', { look: { ring: WINGS.id }, ringColor: '#00ff00' }), WORN[1]!, WORN[2]!));
    await table.advance(TOKEN_INTERVAL_MS);
    const changes = table.sent.slice(before).map(({ body }) => body).filter((body): body is Extract<GmMessage, { t: 'delta' }> => body.t === 'delta');
    expect(changes).toHaveLength(1);
    expect(changes[0]?.set).toBeUndefined();
    expect(changes[0]?.lists?.tokens?.patch?.map((patch) => Object.keys(patch).sort())).toEqual([['id', 'ring']]);
  });

  it('follow a token whose look changed: its new look goes, and the ring nobody wears any more leaves the table', async () => {
    const table = await started();
    const worn = lastList(table).tokens[0]?.look;
    await table.set(withTokens(token('a', { look: { ring: 'atlas:wood' }, ringColor: '#ff0000' }), WORN[1]!, WORN[2]!));
    await table.advance(TOKEN_INTERVAL_MS);
    const list = lastList(table);
    expect(list.tokens[0]?.look).not.toBe(worn);
    expect(list.looks?.[list.tokens[0]?.look ?? '']).toEqual({ ring: 'atlas:wood' });
    expect(list.rings).toBeUndefined();
  });

  it('reach a player who joins late, with the list whole', async () => {
    const table = await started();
    table.pages.join('ana');
    table.share.resend('ana');
    await table.advance(TOKEN_INTERVAL_MS);
    const list = table.pages.of('ana').last('tokens');
    expect(Object.keys(list?.looks ?? {})).toHaveLength(2);
    expect(list?.tokens.filter((entry) => entry.look !== undefined)).toHaveLength(2);
  });

  it('follow a ring that comes later, and one that is deleted, as the default ring until then and from then on', async () => {
    const table = await started(withTokens(token('a', { look: { ring: 'own-ring-late' } })));
    expect(lastList(table).tokens[0]?.look).toBeUndefined();
    rig.rings.set('own-ring-late', ownRing('own-ring-late', 'Wyvern wings.webp'));
    rig.ringsChanged('own-ring-late');
    table.atlasChanged();
    await table.advance(TOKEN_INTERVAL_MS);
    expect(lastList(table).tokens[0]?.look).toBeDefined();
    rig.rings.delete('own-ring-late');
    rig.ringsChanged('own-ring-late');
    table.atlasChanged();
    await table.advance(TOKEN_INTERVAL_MS);
    const list = lastList(table);
    expect(list.tokens[0]?.look).toBeUndefined();
    expect(list.tokens[0]?.ring).not.toBeNull();
    expect('looks' in list || 'rings' in list).toBe(false);
  });

  it('never name the ring of a token hidden while its picture was being read', async () => {
    let open: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => { open = resolve; });
    const wingsHash = await sha256Hex(WINGS_BYTES);
    const store = fakeStoring();
    const slow: AssetStoring = { ...store, refOf: async (bytes, mime, use, path) => (path?.startsWith(RINGS) ? gate.then(() => store.refOf(bytes, mime, use, path)) : store.refOf(bytes, mime, use, path)) };
    const table = await started(withTokens(token('a', { look: { ring: WINGS.id } }), token('b')), slow);
    expect(lastList(table).tokens.map((entry) => entry.look)).toEqual([undefined, undefined]);
    await table.set(withTokens(token('a', { look: { ring: WINGS.id }, isHidden: true }), token('b')));
    await table.advance(TOKEN_INTERVAL_MS);
    open();
    await table.advance(1000);
    expect(lastList(table).tokens).toHaveLength(1);
    expect(JSON.stringify(table.sent)).not.toContain(wingsHash);
  });

  it('go out once every picture of a look is read, also where the last of them cannot be sent', async () => {
    let refuse: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => { refuse = resolve; });
    const store = fakeStoring();
    // The ring is read at once; the background's storage answers later, and with nothing.
    const slow: AssetStoring = { ...store, refOf: async (bytes, mime, use, path) => (path === 'art/c.webp' ? gate.then(() => null) : store.refOf(bytes, mime, use, path)) };
    const table = await started(withTokens(token('a', { look: { ring: WINGS.id, background: { picture: 'art/c.webp' } } })), slow);
    expect(lastList(table).tokens[0]?.look).toBeUndefined();
    refuse();
    await table.advance(TOKEN_INTERVAL_MS);
    const list = lastList(table);
    // The look goes without the background it cannot send, as the ring alone.
    expect(list.tokens[0]?.look).toBeDefined();
    expect(list.looks?.[list.tokens[0]?.look ?? '']?.background).toBeUndefined();
  });

  it('send a picture again that changed under the same path', async () => {
    const bytes = new Map(IMAGES);
    const stamps = new Map<string, string>();
    const table = shareHarness(withTokens(...WORN), bytes, undefined, undefined, undefined, undefined, (path) => stamps.get(path) ?? null);
    table.share.start();
    await table.set(withTokens(...WORN));
    await table.advance(TOKEN_INTERVAL_MS);
    const ringOf = (list: ReturnType<typeof lastList>): string | undefined => list.rings?.[list.looks?.[list.tokens[0]?.look ?? '']?.ring ?? '']?.picture.hash;
    expect(ringOf(lastList(table))).toBe(await sha256Hex(WINGS_BYTES));
    // The ring's picture goes, and comes back with other bytes at the same path.
    const redrawn = new Uint8Array([9, 9, 9, 2]);
    bytes.set(`${RINGS}/Wyvern wings.webp`, redrawn);
    stamps.set(`${RINGS}/Wyvern wings.webp`, 'restored');
    rig.ringsChanged(WINGS.id);
    table.atlasChanged();
    // Read again, then sent with the next list.
    await table.advance(TOKEN_INTERVAL_MS);
    await table.advance(TOKEN_INTERVAL_MS);
    expect(ringOf(lastList(table))).toBe(await sha256Hex(redrawn));
  });

  it('carry the colour of a token without a ring beside its look where the look dyes something, never in its ring', async () => {
    const glowing = (ringColor: string): TokenEntity => token('a', { look: { ring: null, effects: [{ picture: 'art/c.webp', span: 2, at: 'behind', tint: true }] }, ringColor });
    const table = await started(withTokens(glowing('#f16677'), token('b', { look: { ring: null, effects: [{ picture: 'art/c.webp', span: 2, at: 'behind' }] }, ringColor: '#f16677' })));
    const [a, b] = lastList(table).tokens;
    // An older page draws no ring, as before; a newer one dyes the effect.
    expect(a?.ring).toBeNull();
    expect(a?.lookColour).toBe('#f16677');
    // A look that dyes nothing needs no colour.
    expect(b?.lookColour).toBeUndefined();
    await table.set(withTokens(glowing('#2563eb'), token('b', { look: { ring: null, effects: [{ picture: 'art/c.webp', span: 2, at: 'behind' }] }, ringColor: '#f16677' })));
    await table.advance(TOKEN_INTERVAL_MS);
    expect(lastList(table).tokens[0]?.lookColour).toBe('#2563eb');
  });

  it('start anew with another scene, naming only its own tokens\' looks', async () => {
    const table = await started();
    await table.set(sceneState({ mapPath: 'Scenes/Other.atlasmap', objects: { ...sceneState().objects, tokens: { b: WORN[1]! } } }));
    await table.advance(TOKEN_INTERVAL_MS);
    const list = lastList(table);
    expect(list.tokens).toHaveLength(1);
    expect(Object.values(list.looks ?? {})).toEqual([{ ring: 'atlas:oak' }]);
    expect(list.rings).toBeUndefined();
  });
});
