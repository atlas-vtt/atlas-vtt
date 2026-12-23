// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { SeatSource } from '../../../src/app/online/gm/seatSource.ts';
import { TOKEN_INTERVAL_MS } from '../../../src/app/online/gm/TokenShare.ts';
import { PlayerDrawings } from '../../../src/app/online/gm/playerDrawings.ts';
import { PlayerFollows } from '../../../src/app/online/gm/playerFollows.ts';
import { PlayerMeasures } from '../../../src/app/online/gm/playerMeasures.ts';
import type { ObservedStore, SceneStore } from '../../../src/app/online/gm/atlasView.ts';
import { parsePlayerMessage, type GmMessage, type LivePlace, type PlayerMessage } from '../../../src/app/online/protocol/index.ts';
import { installPointerEvents } from '../../helpers/pointerEvents';
import { shareHarness } from '../online/gm/shareHarness.ts';
import { ALIAS, ANA, BEN, SCENE } from '../online/gm/realStore';
import { carry, endRigs, rig, steps, type Rig } from './windowRig';

/** What phones send at a table that also moves tokens on the player window: the scene, its history and the drags are Atlas's own. */

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 5));

interface Phones {
  readonly told: GmMessage[];
  send(from: string, message: Record<string, unknown>): void;
}

function phones({ table }: Rig): Phones {
  const store = table.store as unknown as SceneStore;
  const told: GmMessage[] = [];
  const now = (): number => 0;
  const map = (): { width: number; height: number } => ({ width: 2000, height: 1500 });
  const follows = new PlayerFollows(table.store, { context: table.context, now, playerToken: () => true });
  const measures = new PlayerMeasures(store, { now, seated: () => true, scene: () => SCENE, map });
  const drawings = new PlayerDrawings(store, { send: (body) => void told.push(body), now, allowed: () => true, seated: () => true, map, changed: () => undefined });
  drawings.setScene(SCENE);
  return {
    told,
    send: (from, message) => {
      const read: PlayerMessage | null = parsePlayerMessage({ scene: SCENE, ...message });
      if (read?.t === 'follow') follows.receive(from, read);
      else if (read?.t === 'measure-keep') measures.receive(from, read);
      else if (read?.t === 'draw-add') drawings.receive(from, read);
      else if (read?.t === 'move') table.moves.receive(from, read);
      else throw new Error(`not read: ${JSON.stringify(message)}`);
    },
  };
}

const follow = { t: 'follow', id: ALIAS.bear, leader: ALIAS.ogre };
const measure = { t: 'measure-keep', measure: { shape: 'cone', pts: [100, 100, 300, 100] } };
const draw = (n: number): Record<string, unknown> => ({ t: 'draw-add', n, mode: 'pen', pts: [100, 100, 200, 200, 300, 100], look: { colour: '#e93147', size: 'm' } });

const made = ({ table }: Rig): unknown[] => {
  const { tokens, drawings, measures } = table.store.getState().objects;
  return [tokens.bear?.follows, Object.keys(drawings ?? {}).length, Object.keys(measures ?? {}).length];
};

describe('what phones send while a finger drags a token on the player window', () => {
  beforeEach(installPointerEvents);
  afterEach(endRigs);

  it.each([
    ['called off', 'pointercancel', 0],
    ['put down', 'pointerup', 1],
  ])('joins no undo step of a drag that is %s: a follow, a measurement and a drawing are not taken until it has ended', (_how, end, taken) => {
    const r = rig();
    const page = phones(r);
    carry(r, [105, 105], [245, 105]);
    page.send(BEN, follow);
    page.send(BEN, measure);
    page.send(BEN, draw(1));
    expect(made(r)).toEqual([undefined, 0, 0]);
    expect(page.told).toEqual([{ t: 'draw-refused', scene: SCENE, n: 1, reason: 'busy' }]);

    r.point(end, 245, 105);
    expect(steps(r)).toBe(taken);
    page.send(BEN, follow);
    page.send(BEN, measure);
    page.send(BEN, draw(2));
    expect(made(r)).toEqual(['ogre', 1, 1]);
    expect(steps(r)).toBe(taken + 3);
    // Each is a step of its own, and the drag's another
    r.table.history.getState().undo();
    expect(made(r)).toEqual(['ogre', 0, 1]);
    expect(r.place('ogre')).toEqual(taken === 1 ? [245, 105] : [105, 105]);
  });

  it('never moves the token out from under the finger, nor from where it was put down, though that is where the move found it', async () => {
    const r = rig();
    const page = phones(r);
    carry(r, [105, 105], [245, 105]);
    page.send(ANA, { t: 'move', id: ALIAS.ogre, x: 735, y: 315 });
    expect(r.table.sent).toEqual([{ body: { t: 'move-refused', scene: SCENE, id: ALIAS.ogre, x: 245, y: 105 }, to: ANA }]);
    r.point('pointerup', 245, 105);
    await tick();
    expect(r.place('ogre')).toEqual([245, 105]);
    expect(steps(r)).toBe(1);
  });

  it('moves another token once the finger let go, as a step of its own', async () => {
    const r = rig();
    const page = phones(r);
    carry(r, [105, 105], [245, 105]);
    page.send(BEN, { t: 'move', id: ALIAS.bear, x: 735, y: 315 });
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
