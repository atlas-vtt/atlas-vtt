import type { GmMessage } from '../../../../src/app/online/protocol/index.ts';
import type { TokenEntity } from '../../../../src/app/types';
import type { SceneState } from '../../../../src/app/online/gm/atlasView.ts';
import type { SeatSource } from '../../../../src/app/online/gm/seatSource.ts';
import { createDefaultInitiativeState, type InitiativeEntry, type InitiativeState } from '../../../../src/app/types/initiativeTypes';
import { tableControlsStore } from '../../../../src/app/stores/tableControlsStore';
import { afterEach, describe, expect, it } from 'vitest';
import { PLAYER_SETTINGS } from './gmLighting.ts';
import { sceneState, shareHarness, token, type ShareHarness } from './shareHarness.ts';

const ANA = 'a'.repeat(20);
const BEN = 'b'.repeat(20);
const OWNERS: Readonly<Record<string, string>> = { ana: ANA, ben: BEN, spy: ANA };
const IMAGES = new Map([['maps/cave.webp', new Uint8Array([9, 9, 9])]]);
const seats: SeatSource = { onlinePlayers: () => [ANA, BEN], ownerOf: (id) => OWNERS[id], claimOf: (_map, id) => (OWNERS[id] === undefined ? null : 'taken') };

const character = (id: string, name: string, changes: Partial<TokenEntity>): TokenEntity => ({ ...token(id, changes), kind: 'character', name } as TokenEntity);
const entry = (tokenId: string, order: number, isActive: boolean): InitiativeEntry => ({
  id: `e-${tokenId}`, tokenId, name: tokenId, initiative: 10, initiativeModifier: 0, imagePath: '', isActive, isNPC: true, order,
});
/** The goblin holds the turn and Ana's token fights too; Ben's stays out of the fight. */
const fight = (): InitiativeState => ({ ...createDefaultInitiativeState(), isActive: true, round: 1, entries: [entry('goblin', 0, true), entry('ana', 1, false)] });

/** Ana's token, Ben's, the GM's goblin, and a spy of Ana's the GM hid, in a fight where players move only on their turn. */
function cave(): SceneState {
  const state = sceneState();
  const tokens = {
    ana: character('ana', 'Ana', { x: 200, y: 200 }),
    ben: character('ben', 'Ben', { x: 400, y: 200 }),
    goblin: character('goblin', 'Goblin', { x: 600, y: 200 }),
    spy: character('spy', 'Spy', { x: 800, y: 200, isHidden: true }),
  };
  return { ...state, objects: { ...state.objects, tokens }, initiative: fight() } as SceneState;
}

async function started(): Promise<ShareHarness> {
  const state = cave();
  const table = shareHarness(state, IMAGES, seats);
  table.pages.join(ANA, BEN);
  table.settings = { ...PLAYER_SETTINGS, movesOnTurn: true };
  table.share.start();
  await table.set(state);
  await table.advance(1000);
  return table;
}

/** The id `player`'s page knows a token by, by its name. */
const aliasOf = (table: ShareHarness, player: string, name: string): string => table.pages.of(player).tokens.find((shared) => shared.name === name)?.id ?? '';
const sceneOf = (table: ShareHarness, player: string): string => table.pages.of(player).last('tokens')?.scene ?? '';
const turn = (table: ShareHarness, player: string, id: string, rotation: number, scene = sceneOf(table, player)): void => table.share.receive(player, { t: 'turn', scene, id, rotation });
const refusals = (table: ShareHarness): { readonly body: GmMessage; readonly to: string | undefined }[] => table.sent.filter(({ body }) => body.t === 'turn-refused').map(({ body, to }) => ({ body, to }));

afterEach(() => {
  tableControlsStore.setState({ paused: false, playMode: 'table' });
});

describe('a player\'s turn of their token at the table', () => {
  it('turns it in the GM\'s store, and every page sees it turned in the next token list', async () => {
    const table = await started();
    const ben = aliasOf(table, BEN, 'Ben');
    turn(table, BEN, ben, 270);
    expect(table.state().objects.tokens.ben?.rotation).toBe(270);
    await table.advance(1000);
    expect(table.pages.of(BEN).tokens.find((shared) => shared.id === ben)?.rotation).toBe(270);
    expect(table.pages.of(ANA).tokens.find((shared) => shared.name === 'Ben')?.rotation).toBe(270);
    expect(refusals(table)).toEqual([]);
  });

  it('is refused out of its turn and while play is paused, saying why to the sender alone', async () => {
    const table = await started();
    const scene = sceneOf(table, ANA);
    const ana = aliasOf(table, ANA, 'Ana');
    const ben = aliasOf(table, BEN, 'Ben');
    turn(table, ANA, ana, 90);
    tableControlsStore.setState({ paused: true });
    turn(table, BEN, ben, 90);
    expect(refusals(table)).toEqual([
      { body: { t: 'turn-refused', scene, id: ana, reason: 'turn' }, to: ANA },
      { body: { t: 'turn-refused', scene: sceneOf(table, BEN), id: ben, reason: 'paused' }, to: BEN },
    ]);
    expect(table.state().objects.tokens.ana?.rotation).toBeUndefined();
    expect(table.state().objects.tokens.ben?.rotation).toBeUndefined();
  });

  it('is refused without a reason for another\'s token, a token not in the sender\'s list, a hidden one and another scene', async () => {
    const table = await started();
    const before = table.state().objects.tokens;
    const ben = aliasOf(table, ANA, 'Ben');
    const goblin = aliasOf(table, ANA, 'Goblin');
    expect(table.pages.of(ANA).tokens.some((shared) => shared.name === 'Spy')).toBe(false);
    const unlisted = '9'.repeat(24);
    tableControlsStore.setState({ paused: false });
    turn(table, BEN, goblin, 90);
    turn(table, ANA, ben, 90);
    turn(table, ANA, unlisted, 90);
    turn(table, BEN, aliasOf(table, BEN, 'Ben'), 90, 'an-old-scene');
    const scene = sceneOf(table, ANA);
    expect(refusals(table)).toEqual([
      { body: { t: 'turn-refused', scene, id: goblin }, to: BEN },
      { body: { t: 'turn-refused', scene, id: ben }, to: ANA },
      { body: { t: 'turn-refused', scene, id: unlisted }, to: ANA },
      { body: { t: 'turn-refused', scene: 'an-old-scene', id: aliasOf(table, BEN, 'Ben') }, to: BEN },
    ]);
    expect(table.state().objects.tokens).toBe(before);
  });
});
