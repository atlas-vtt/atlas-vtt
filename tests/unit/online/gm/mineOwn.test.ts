import { describe, expect, it } from 'vitest';
import type { GmMessage } from '../../../../src/app/online/protocol/index.ts';
import type { SceneState } from '../../../../src/app/online/gm/atlasView.ts';
import { TOKEN_INTERVAL_MS } from '../../../../src/app/online/gm/TokenShare.ts';
import { withPlayerAudience } from '../../../../src/app/resources/playerAudience';
import { HP_RESOURCE } from '../../../../src/app/resources/resourceDefinitions';
import type { TokenEntity } from '../../../../src/app/types';
import type { InitiativeEntry } from '../../../../src/app/types/initiativeTypes';
import { boundOwnership } from './fakeSeats.ts';
import { sceneState, shareHarness, token, type ShareHarness } from './shareHarness.ts';

const ANA = 'a'.repeat(20);
const BEN = 'b'.repeat(20);
const ART = new Map([['maps/cave.webp', new Uint8Array([1])]]);
/** A number found nowhere else in the messages. */
const ANAS_HP = 700_123;

const creature = (id: string, x: number, current: number): TokenEntity => token(id, { kind: 'character', name: id, x, resources: { hp: { current, max: 900_000 } } } as Partial<TokenEntity>);
type Mine = Extract<GmMessage, { t: 'mine' }>;
const lastMine = (share: ShareHarness, player: string): Mine | undefined => share.pages.of(player).all('mine').at(-1);

async function table(extra: object = {}): Promise<{ readonly share: ShareHarness; readonly owners: ReturnType<typeof boundOwnership>; readonly state: SceneState; readonly pass: () => Promise<void> }> {
  const tokens = { f: creature('f', 1, ANAS_HP), r: creature('r', 2, 5), ogre: creature('ogre', 3, 7) };
  const state = { ...sceneState({ objects: { ...sceneState().objects, tokens } }), ...extra } as SceneState;
  const owners = boundOwnership([{ id: ANA, name: 'Ana' }, { id: BEN, name: 'Ben' }]);
  owners.welcome([{ id: ANA, name: 'Ana' }, { id: BEN, name: 'Ben' }]);
  owners.give(['f'], {}, ANA);
  owners.give(['r'], {}, BEN);
  const share = shareHarness(state, ART, owners);
  share.rules = { resources: [withPlayerAudience(HP_RESOURCE, 'own')], conditions: [] };
  share.pages.join(ANA, BEN);
  const pass = async (): Promise<void> => {
    await share.settle();
    await share.advance(TOKEN_INTERVAL_MS);
  };
  share.share.start();
  await share.set(state);
  await pass();
  return { share, owners, state, pass };
}

describe('a resource each player sees on their own tokens alone', () => {
  it('reaches a token\'s player and nobody else, and is in no list', async () => {
    const { share } = await table();
    const mine = lastMine(share, ANA);
    const [own] = mine?.tokens ?? [];
    expect(mine?.bars).toEqual({ [own ?? '']: [{ colour: HP_RESOURCE.color, direction: 'drains', defeats: true, current: ANAS_HP, max: 900_000, slot: 0 }] });
    expect(JSON.stringify(share.pages.of(BEN).inbox)).not.toContain(String(ANAS_HP));
    expect(share.pages.of(ANA).tokens.map((shared) => shared.ui?.bars)).toEqual([[], [], []]);
  });

  it('follows its value, and goes once the GM shows it otherwise', async () => {
    const { share, state, pass } = await table();
    await share.set({ ...state, objects: { ...state.objects, tokens: { ...state.objects.tokens, f: creature('f', 1, 3) } } });
    await pass();
    expect(Object.values(lastMine(share, ANA)?.bars ?? {})[0]?.[0]?.current).toBe(3);
    share.rules = { resources: [withPlayerAudience(HP_RESOURCE, 'hidden')], conditions: [] };
    share.atlasChanged();
    await pass();
    expect(lastMine(share, ANA)).not.toHaveProperty('bars');
  });
});

describe('the initiative the GM asks for', () => {
  const entry = (tokenId: string, order: number, changes: Partial<InitiativeEntry>): InitiativeEntry => ({ id: `e-${tokenId}`, tokenId, name: tokenId, initiative: 0, initiativeModifier: 0, imagePath: '', isActive: false, isNPC: true, order, awaitingInitiative: true, ...changes });

  it('is told to the token\'s player alone, as the formula they roll, by name where players read names', async () => {
    const { share } = await table({ initiative: { entries: [entry('f', 0, { asked: { id: 'ask-f', formula: '1d20+3' } }), entry('r', 1, {}), entry('ogre', 2, { asked: { id: 'ask-ogre', formula: '1d20+9' } })], round: 0, isActive: false } });
    share.settings = { ...share.settings, playersRollInitiative: true, showNames: false };
    share.atlasChanged();
    await share.settle();
    expect(lastMine(share, ANA)?.asks).toEqual([{ id: 'ask-f', formula: '1d20+3' }]);
    expect(lastMine(share, BEN)).not.toHaveProperty('asks');
    expect(JSON.stringify(share.sent)).not.toContain('1d20+9');
    // With one token there is nothing to tell apart
    share.settings = { ...share.settings, showNames: true };
    share.atlasChanged();
    await share.settle();
    expect(lastMine(share, ANA)?.asks).toEqual([{ id: 'ask-f', formula: '1d20+3' }]);
  });

  it('is asked of a player\'s tokens on every floor, each by name, and of none the GM hides', async () => {
    const levels = [{ id: 'ground', name: 'Ground', elevation: { bottom: 0, top: 10 } }, { id: 'cellar', name: 'Cellar', elevation: { bottom: -10, top: 0 } }];
    const on = (id: string, level: string, changes: Partial<TokenEntity> = {}): TokenEntity => ({ ...creature(id, 1, 5), level, ...changes });
    const tokens = { f: on('f', 'ground'), g: on('g', 'cellar'), h: on('h', 'cellar', { isHidden: true }), r: on('r', 'cellar') };
    const asked = Object.keys(tokens).map((id, order) => entry(id, order, { asked: { id: `ask-${id}`, formula: '1d20' } }));
    const { share, owners, pass } = await table({ levels, viewedLevel: 'ground', objects: { ...sceneState().objects, tokens }, initiative: { entries: asked, round: 0, isActive: false } });
    owners.give(['g', 'h'], {}, ANA);
    share.settings = { ...share.settings, playersRollInitiative: true, showNames: true };
    share.atlasChanged();
    await pass();
    expect(lastMine(share, ANA)?.tokens).toHaveLength(1);
    expect(lastMine(share, ANA)?.asks).toEqual([{ id: 'ask-f', formula: '1d20', name: 'f' }, { id: 'ask-g', formula: '1d20', name: 'g' }]);
    expect(lastMine(share, BEN)?.asks).toEqual([{ id: 'ask-r', formula: '1d20' }]);
  });
});
