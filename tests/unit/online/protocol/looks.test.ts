import { describe, expect, it } from 'vitest';
import { DeltaReader, MAX_LOOKS, parseGmMessage, type AssetRef, type GmMessage } from '../../../../src/app/online/protocol/index.ts';

const ref = (digit: string, mime = 'image/webp'): AssetRef => ({ hash: digit.repeat(64), size: 10, mime, id: digit.repeat(64) });
const alias = (digit: string): string => digit.repeat(24);
const RING = { picture: ref('a'), opening: { x: 0, y: 0.1, radius: 0.5 }, aspect: 1.2, span: 2, recolours: true };
const token = (digit: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: alias(digit), x: 10, y: 10, size: 70, cells: 1, rotation: 0, art: ref('9'), name: null, ring: { colour: '#ff0000', size: 76 }, claim: null, badge: null, ui: null, ...extra,
});
const tokens = (extra: Record<string, unknown>): Record<string, unknown> => ({ t: 'tokens', scene: 'scene-1', seq: 1, cell: 70, snap: null, tokens: [token('1', { look: '0123456789ab' }), token('2')], ...extra });
const read = (value: Record<string, unknown>): Extract<GmMessage, { t: 'tokens' }> => {
  const message = parseGmMessage(value);
  if (message?.t !== 'tokens') throw new Error('not read as a token list');
  return message;
};

describe('the looks a token list carries', () => {
  it('keeps trimmed overflow and drops looks with incomplete eraser strokes', () => {
    const over = { at: 0, width: 180, erasures: [[300, 5, -4600, 220, -4100]] };
    const message = read(tokens({ looks: {
      aaaaaaaaaaaa: { ring: 'atlas:oak', over },
      bbbbbbbbbbbb: { ring: 'atlas:oak', over: { ...over, erasures: [[50, 20]] } },
    } }));
    expect(message.looks).toEqual({ aaaaaaaaaaaa: { ring: 'atlas:oak', over } });
  });

  it('reads a table of looks and own rings, each token naming its look', () => {
    const message = read(tokens({
      rings: { aaaaaaaaaaaa: { ...RING, shape: ref('b'), animation: ref('c', 'video/webm') } },
      looks: {
        '0123456789ab': { ring: 'aaaaaaaaaaaa', art: { picture: ref('d'), scale: 1.5, x: 0, y: -0.2 }, over: 'top', effects: [{ picture: ref('e'), span: 2, at: 'behind', tint: true }] },
        bbbbbbbbbbbb: { ring: 'atlas:oak', background: { gradient: ['#000000', '#ffffff'] } },
      },
    }));
    expect(message.tokens.map((entry) => entry.look)).toEqual(['0123456789ab', undefined]);
    expect(message.rings?.aaaaaaaaaaaa?.animation?.mime).toBe('video/webm');
    expect(message.looks?.['0123456789ab']?.effects?.[0]?.tint).toBe(true);
    expect(message.looks?.bbbbbbbbbbbb?.ring).toBe('atlas:oak');
  });

  it('leaves out a look that cannot be read, and only that one: the tokens and the other looks stay', () => {
    const message = read(tokens({
      rings: { aaaaaaaaaaaa: RING, cccccccccccc: { ...RING, span: 9 } },
      looks: {
        '0123456789ab': { ring: 'aaaaaaaaaaaa' },
        dddddddddddd: { ring: 'cccccccccccc' },
        eeeeeeeeeeee: { ring: 'ffffffffffff' },
        '111111111111': { ring: null, art: { scale: 0 , x: 0, y: 0 } },
        '222222222222': { ring: 'atlas:iron', effects: [{ picture: ref('e'), span: 1, at: 'sideways' }] },
        'not a name': { ring: null, over: 'top' },
        '333333333333': { ring: 'atlas:iron', over: 'top' },
        '444444444444': { ring: 'atlas:iron', over: { at: 135, width: 90 } },
        '555555555555': { ring: 'atlas:iron', over: { at: 135, width: 4000 } },
      },
    }));
    expect(message.tokens).toHaveLength(2);
    expect(Object.keys(message.rings ?? {})).toEqual(['aaaaaaaaaaaa']);
    expect(Object.keys(message.looks ?? {}).sort()).toEqual(['0123456789ab', '333333333333', '444444444444']);
    expect(message.looks?.['444444444444']?.over).toEqual({ at: 135, width: 90 });
  });

  it('keeps a token whose look name cannot be read, wearing none', () => {
    const message = read(tokens({ tokens: [token('1', { look: 42 }), token('2', { look: 'NOT-HEX-NAME' })], looks: {} }));
    expect(message.tokens.map((entry) => entry.look)).toEqual([undefined, undefined]);
  });

  it('reads no further than the most looks a table holds', () => {
    const looks = Object.fromEntries(Array.from({ length: MAX_LOOKS + 5 }, (_, index) => [index.toString(16).padStart(12, '0'), { ring: 'atlas:iron', over: 'top' }]));
    expect(Object.keys(read(tokens({ looks })).looks ?? {})).toHaveLength(MAX_LOOKS);
  });

  it('reads whether the GM keeps telling the last look, with a table and without, and nothing else for it', () => {
    expect(read(tokens({ keeps: true })).keeps).toBe(true);
    expect(read(tokens({ keeps: true, looks: { '0123456789ab': { ring: 'atlas:oak' } } }))).toMatchObject({ keeps: true, looks: { '0123456789ab': { ring: 'atlas:oak' } } });
    for (const keeps of [undefined, false, 1, 'true']) expect('keeps' in read(tokens({ keeps }))).toBe(false);
  });

  it('reads a list from a GM that sends no looks as it always did, with no table', () => {
    const message = read({ t: 'tokens', scene: 'scene-1', cell: 70, snap: null, tokens: [token('1')] });
    expect('looks' in message || 'rings' in message || 'look' in (message.tokens[0] ?? {})).toBe(false);
  });

  it('follows a change of the table as a delta, and one of a token\'s look alone as a patch of that token', () => {
    const reader = new DeltaReader();
    reader.read(read(tokens({ looks: { '0123456789ab': { ring: 'atlas:oak' } } })));
    const changed = reader.read({ t: 'delta', of: 'tokens', scene: 'scene-1', seq: 2, set: { looks: { '0123456789ab': { ring: 'atlas:wood' } } } });
    expect(changed !== null && changed !== 'gap' && changed.t === 'tokens' && changed.looks?.['0123456789ab']?.ring).toBe('atlas:wood');
    const worn = reader.read({ t: 'delta', of: 'tokens', scene: 'scene-1', seq: 3, lists: { tokens: { patch: [{ id: alias('2'), look: '0123456789ab' }] } } });
    expect(worn !== null && worn !== 'gap' && worn.t === 'tokens' && worn.tokens[1]?.look).toBe('0123456789ab');
  });
});

describe('the looks of the tokens players see below', () => {
  it('reads a below-sight table and a seen token\'s look, and keeps the token when its look is malformed', () => {
    const floor = { lights: [], tokens: [], held: [], seen: [{ id: alias('1'), art: null, ring: '#ffffff', look: '0123456789ab' }, { id: alias('2'), art: null, ring: null, look: 7 }] };
    const message = parseGmMessage({ t: 'below-sight', scene: 'scene-1', floors: [floor], looks: { '0123456789ab': { ring: 'atlas:oak' } } });
    expect(message?.t === 'below-sight' && message.floors[0]?.seen.map((seen) => seen.look)).toEqual(['0123456789ab', undefined]);
    expect(message?.t === 'below-sight' && message.looks?.['0123456789ab']?.ring).toBe('atlas:oak');
  });
});
