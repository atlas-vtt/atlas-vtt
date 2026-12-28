import { describe, expect, it } from 'vitest';
import { LookTable } from '../../../../../src/app/online/gm/looks/LookTable.ts';
import type { PictureOf } from '../../../../../src/app/online/gm/looks/lookPictures.ts';
import { MAX_LOOKS, parseGmMessage, type AssetRef } from '../../../../../src/app/online/protocol/index.ts';
import { IRON_RING_ID, shownBuiltInRing } from '../../../../../src/app/tokenLooks/builtInRings';
import type { TokenLook } from '../../../../../src/app/tokenLooks/lookTypes';
import { resolveShownLook } from '../../../../../src/app/tokenLooks/resolveLook';
import type { ShownLook, ShownRing } from '../../../../../src/app/tokenLooks/shownLook';

const RING_PATH = 'atlas-vtt/rings/Dragon of Hollowmere.webp';
const ART_PATH = 'Bestiary/Secret Villain whole.png';

const ref = (digit: string): AssetRef => ({ hash: digit.repeat(64), size: 10, mime: 'image/webp', id: digit.repeat(64) });

const OWN: ShownRing = {
  id: 'ring-of-the-lich-king', builtIn: false, picture: { kind: 'vault', path: RING_PATH }, animation: null,
  opening: { x: 0, y: 0.12, radius: 0.48 }, aspect: 1.4, shape: null, span: 2.2, recolours: true, background: null,
};

const looked = (look: TokenLook | undefined, ringColor?: string): ShownLook =>
  resolveShownLook({ ...(look && { look }), ...(ringColor && { ringColor }) }, null, IRON_RING_ID, (id) => (id === OWN.id ? OWN : shownBuiltInRing(id)));

/** Pictures by path: a reference, null for one that cannot be sent, undefined while it is read. */
function pictures(known: Record<string, AssetRef | null | undefined>): PictureOf {
  return (picture) => (picture.kind === 'vault' ? known[picture.path] : null);
}

let counter = 0;
const randomId = (): string => (counter += 1).toString(16).padStart(24, '0');

describe('the looks players are sent', () => {
  it('names nothing for a token drawn as Atlas always drew one: its own art in Atlas\'s ring or none', () => {
    const table = new LookTable(randomId, pictures({}));
    expect(table.nameOf(looked(undefined))).toBeUndefined();
    expect(table.nameOf(looked({ ring: null }))).toBeUndefined();
    expect(table.nameOf(looked({ ring: IRON_RING_ID }, '#ff0000'))).toBeUndefined();
  });

  it('sends a built-in ring by its id and an own ring whole, its pictures by reference, never a path or the ring\'s id', () => {
    const table = new LookTable(randomId, pictures({ [RING_PATH]: ref('a'), [ART_PATH]: ref('b') }));
    const oak = table.nameOf(looked({ ring: 'atlas:oak' }));
    const own = table.nameOf(looked({ ring: OWN.id, art: { picture: ART_PATH, scale: 1.6, x: 0, y: -0.25 }, over: 'top' }));
    const { table: sent } = table.tableOf([{ look: oak }, { look: own }]);
    expect(sent.looks?.[oak ?? '']).toEqual({ ring: 'atlas:oak' });
    const ownLook = sent.looks?.[own ?? ''];
    expect(ownLook?.art).toEqual({ picture: ref('b'), scale: 1.6, x: 0, y: -0.25 });
    expect(sent.rings?.[ownLook?.ring ?? '']).toEqual({ picture: ref('a'), opening: OWN.opening, aspect: 1.4, span: 2.2, recolours: true });
    const text = JSON.stringify(sent);
    for (const secret of [RING_PATH, ART_PATH, OWN.id, 'Hollowmere', 'Villain']) expect(text).not.toContain(secret);
    // What the GM sends, players read whole.
    const read = parseGmMessage({ t: 'tokens', scene: 's', cell: 70, snap: null, tokens: [], ...sent });
    expect(read?.t === 'tokens' && read.looks).toEqual(sent.looks);
  });

  it('keeps a look\'s name while it stays the same, whatever colour each token wears it in', () => {
    const table = new LookTable(randomId, pictures({ [RING_PATH]: ref('a') }));
    const red = table.nameOf(looked({ ring: OWN.id }, '#ff0000'));
    const blue = table.nameOf(looked({ ring: OWN.id }, '#0000ff'));
    expect(red).toBeDefined();
    expect(blue).toBe(red);
    expect(table.nameOf(looked({ ring: OWN.id, over: 'top' }))).not.toBe(red);
  });

  it('names a look only once its pictures are read, and an own ring that cannot be sent as Atlas\'s own', () => {
    const known: Record<string, AssetRef | null | undefined> = { [RING_PATH]: undefined };
    const table = new LookTable(randomId, pictures(known));
    expect(table.nameOf(looked({ ring: OWN.id }))).toBeUndefined();
    known[RING_PATH] = ref('a');
    table.clear();
    expect(table.nameOf(looked({ ring: OWN.id }))).toBeDefined();
    const refused = new LookTable(randomId, pictures({ [RING_PATH]: null }));
    expect(refused.nameOf(looked({ ring: OWN.id }))).toBeUndefined();
    const name = refused.nameOf(looked({ ring: OWN.id, over: 'top' }));
    expect(refused.tableOf([{ look: name }]).table.looks?.[name ?? '']).toEqual({ ring: IRON_RING_ID, over: { at: 0, width: 180 } });
  });

  it('tells only the looks of the tokens given, and no table where they wear none', () => {
    const table = new LookTable(randomId, pictures({ [RING_PATH]: ref('a') }));
    const oak = table.nameOf(looked({ ring: 'atlas:oak' }));
    const own = table.nameOf(looked({ ring: OWN.id }));
    const { table: sent } = table.tableOf([{ look: oak }, {}]);
    expect(Object.keys(sent.looks ?? {})).toEqual([oak]);
    expect(sent.rings).toBeUndefined();
    expect(own).toBeDefined();
    expect(table.tableOf([{}, {}]).table).toEqual({ keeps: true });
  });

  it('keeps the name of a look worn, and its entry, however many other looks were named meanwhile', () => {
    const table = new LookTable(randomId, pictures({ [RING_PATH]: ref('a') }));
    const worn = looked({ ring: OWN.id, over: 'top' });
    const name = table.nameOf(worn);
    for (let round = 0; round < 3; round++) {
      for (let index = 0; index < 4096; index++) table.nameOf(looked({ ring: 'atlas:oak', background: { colour: `#${(round * 4096 + index).toString(16).padStart(6, '0')}` } }));
      // Each list names the look worn as before, the whole of it there.
      expect(table.nameOf(worn)).toBe(name);
      const { table: sent } = table.tableOf([{ look: table.nameOf(worn) }]);
      expect(sent.looks?.[name ?? '']?.over).toEqual({ at: 0, width: 180 });
      expect(sent.rings?.[sent.looks?.[name ?? '']?.ring ?? '']?.picture).toEqual(ref('a'));
    }
  });

  it('takes the name off tokens whose looks are past the most a table holds', () => {
    const table = new LookTable(randomId, pictures({}));
    const shifted = Array.from({ length: MAX_LOOKS + 3 }, (_, index) => ({ id: index, lookColour: '#aa0000', look: table.nameOf(looked({ ring: 'atlas:oak', over: 'top', effects: [], background: { colour: `#${index.toString(16).padStart(6, '0')}` } })) }));
    const { wear, table: sent } = table.tableOf(shifted);
    const worn = shifted.map(wear);
    expect(Object.keys(sent.looks ?? {})).toHaveLength(MAX_LOOKS);
    // A token that wears none takes no colour for it either.
    expect(worn.filter(({ look }) => look === undefined).every((token) => !('lookColour' in token))).toBe(true);
    expect(worn.filter(({ look }) => look !== undefined)).toHaveLength(MAX_LOOKS);
    expect(worn.every(({ look }) => look === undefined || Object.hasOwn(sent.looks ?? {}, look))).toBe(true);
  });
});
