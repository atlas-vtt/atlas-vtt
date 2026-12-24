import { describe, expect, it } from 'vitest';
import { GM_LEVEL, parseGmMessage, parsePlayerMessage, TURN_GM_LEVEL } from '../../../../src/app/online/protocol/index.ts';

const ID = '1'.repeat(24);

describe('a player\'s turn of a token', () => {
  it('is served by this GM', () => {
    expect(TURN_GM_LEVEL).toBe(19);
    expect(GM_LEVEL).toBeGreaterThanOrEqual(TURN_GM_LEVEL);
  });

  it('is read with a way to look from 0 to 360 degrees, a scene and a token id', () => {
    for (const rotation of [0, 90.5, 360]) expect(parsePlayerMessage({ t: 'turn', scene: 's', id: ID, rotation, later: true }), String(rotation)).toEqual({ t: 'turn', scene: 's', id: ID, rotation });
  });

  it('is refused without a number, below 0, above 360, as NaN or infinite, or with a bad id or scene', () => {
    const turn = { t: 'turn', scene: 's', id: ID, rotation: 90 };
    for (const rotation of [undefined, '90', null, -0.5, 360.5, Number.NaN, Number.POSITIVE_INFINITY]) expect(parsePlayerMessage({ ...turn, rotation }), String(rotation)).toBeNull();
    for (const id of ['gm-token', ID.toUpperCase().replace(/1/g, 'A'), '1'.repeat(23), 7]) expect(parsePlayerMessage({ ...turn, id }), String(id)).toBeNull();
    for (const scene of ['', 's'.repeat(65), 3]) expect(parsePlayerMessage({ ...turn, scene }), String(scene)).toBeNull();
  });

  it('refused, is read with its reason where it names the turn or a pause, and without any other', () => {
    const refused = { t: 'turn-refused', scene: 's', id: ID };
    expect(parseGmMessage(refused)).toEqual(refused);
    expect(parseGmMessage({ ...refused, reason: 'turn' })).toEqual({ ...refused, reason: 'turn' });
    expect(parseGmMessage({ ...refused, reason: 'paused' })).toEqual({ ...refused, reason: 'paused' });
    for (const reason of ['place', 'TURN', 1, null]) expect(parseGmMessage({ ...refused, reason }), String(reason)).toEqual(refused);
    expect(parseGmMessage({ ...refused, id: 'gm-token' })).toBeNull();
    expect(parseGmMessage({ t: 'turn-refused', id: ID })).toBeNull();
  });
});
