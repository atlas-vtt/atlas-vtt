// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { SeatSource } from '../../../src/app/online/gm/seatSource.ts';
import { TOKEN_INTERVAL_MS } from '../../../src/app/online/gm/TokenShare.ts';
import type { ObservedStore } from '../../../src/app/online/gm/atlasView.ts';
import type { LivePlace } from '../../../src/app/online/protocol/index.ts';
import { installPointerEvents } from '../../helpers/pointerEvents';
import { shareHarness } from '../online/gm/shareHarness.ts';
import { ALIAS, ANA, BEN, SCENE } from '../online/gm/realStore';
import { carry, endRigs, rig, steps } from './windowRig';

/** What phones do and see at a table that also moves tokens on the player window: the scene, its history and the drags are Atlas's own. */

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 5));
const move = (id: string): { t: 'move'; scene: string; id: string; x: number; y: number } => ({ t: 'move', scene: SCENE, id, x: 735, y: 315 });

describe('a token a finger drags on the player window', () => {
  beforeEach(installPointerEvents);
  afterEach(endRigs);

  it('is never moved from under it by a phone, nor from where it was put down, though that is where the move found it', async () => {
    const r = rig();
    carry(r, [105, 105], [245, 105]);
    r.table.moves.receive(ANA, move(ALIAS.ogre));
    expect(r.table.sent).toEqual([{ body: { t: 'move-refused', scene: SCENE, id: ALIAS.ogre, x: 245, y: 105 }, to: ANA }]);
    r.point('pointerup', 245, 105);
    await tick();
    expect(r.place('ogre')).toEqual([245, 105]);
    expect(steps(r)).toBe(1);
  });

  it('lets a phone move another once it is let go of, as a step of its own', async () => {
    const r = rig();
    carry(r, [105, 105], [245, 105]);
    r.table.moves.receive(BEN, move(ALIAS.bear));
    expect(r.place('bear')).toEqual([315, 105]);
    r.point('pointerup', 245, 105);
    await tick();
    expect(r.place('bear')).toEqual([735, 315]);
    expect(r.table.sent).toEqual([]);
    expect(steps(r)).toBe(2);
  });

  it('is shown to everyone with the ruler of its way and as nobody\'s pointer, where the GM\'s own drag names the GM', async () => {
    const r = rig();
    r.edit((draft) => Object.assign(draft, { background: 'maps/cave.webp', _audioDirty: false }));
    const seats: SeatSource = { onlinePlayers: () => [ANA], ownerOf: () => undefined, claimOf: () => null };
    const table = shareHarness({} as never, new Map([['maps/cave.webp', new Uint8Array([1])]]), seats, r.table.store as unknown as ObservedStore);
    table.settings = { ...table.settings, showCursors: true };
    table.pages.join(ANA);
    table.share.start();
    await table.advance(TOKEN_INTERVAL_MS);
    const last = (): LivePlace | undefined => table.sent.flatMap(({ body }) => (body.t === 'live' ? body.tokens : [])).at(-1);

    carry(r, [105, 105], [385, 105]);
    await table.advance(40);
    expect(last()).toMatchObject({ x: 385, path: [[105, 105], [385, 105]] });
    expect(last()).not.toHaveProperty('by');
    r.point('pointerup', 385, 105);
    await table.advance(40);
    expect(last()).toMatchObject({ x: 385, end: true });
    expect(last()).not.toHaveProperty('by');

    r.edit((draft) => Object.assign(draft, { heldTokens: { ogre: { x: 385, y: 105 } } }));
    r.edit((draft) => { draft.objects.tokens.ogre!.x = 525; });
    await table.advance(40);
    expect(last()).toMatchObject({ x: 525, by: 'gm' });
  });
});
