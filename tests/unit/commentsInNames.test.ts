import { describe, expect, it } from 'vitest';
import { bookQuestOf } from '../../src/app/online/gm/book/bookQuests';
import { readyAbility } from '../../src/app/characters/abilities/readyAbility';
import type { RulesLookup } from '../../src/app/gameSystems/mapRules';
import { turnBannerOf } from '../../src/app/initiative/banner/turnBanner';
import { fightForPlayers } from '../../src/app/initiative/playersFight';
import { tokenLabel } from '../../src/app/online/gm/atlasView';
import type { DiceSource } from '../../src/app/online/gm/atlasDice';
import { InitiativeAsks } from '../../src/app/online/gm/initiativeAsks';
import { sharedInitiative } from '../../src/app/online/gm/initiativeInputs';
import { RollShare } from '../../src/app/online/gm/RollShare';
import { cutLine } from '../../src/app/online/gm/shownText';
import { bookItemOf } from '../../src/app/online/gm/book/bookItem';
import { clippedLine } from '../../src/app/online/gm/book/bookTexts';
import { lootCardOf } from '../../src/app/online/gm/log/lootCard';
import { restRecordOf } from '../../src/app/online/gm/log/restEntry';
import type { LootDraw } from '../../src/app/loot/lootRoller';
import type { RestSummary } from '../../src/app/recovery/restEvents';
import { pinName } from '../../src/app/tools/pinNames';
import { tokenFace } from '../../src/app/services/playerRollSource';
import { armedValues, namedBareBonus, withArmedBonuses } from '../../src/app/statblocks/rollBonuses/bonusFormula';
import type { TokenEntity } from '../../src/app/types';
import { createDefaultInitiativeState, type InitiativeEntry, type InitiativeState } from '../../src/app/types/initiativeTypes';
import type { DiceRollResult } from '../../src/app/types/diceTypes';

const token = (changes: Partial<TokenEntity>): TokenEntity => ({ id: 'heir', kind: 'character', x: 0, y: 0, imagePath: 'tokens/heir.webp', showNameplate: true, ...changes } as TokenEntity);
const HEIR = token({ name: 'Brannoch %%SECRET%%' });
const RULES = { getCollectionForMap: () => null, getCollectionSettings: () => undefined, playedSystem: () => null } as unknown as RulesLookup;

describe('a comment of the GM\'s in a name players read', () => {
  it.each([
    ['its statblock\'s', token({ statblockPath: 'Heir.md', statblockName: 'Brannoch %%SECRET%%' })],
    ['its own, taken from its statblock', HEIR],
    ['its statblock\'s, its own being nothing but a comment', token({ name: '%%SECRET%%', statblockPath: 'Heir.md', statblockName: 'Brannoch' })],
  ])('is no part of a token\'s name: %s', (_whose, heir) => {
    expect([tokenFace(heir).name, tokenLabel(heir)]).toEqual(['Brannoch', 'Brannoch']);
  });

  it('is no part of what a token without a name is called by its picture', () => {
    expect(['Brannoch %%SECRET%%', '%%SECRET%%'].map((file) => tokenLabel(token({ imagePath: `tokens/${file}.webp` })))).toEqual(['Brannoch', 'Unnamed token']);
  });

  it('leaves a name without one as it is', () => {
    for (const name of ['Brannoch <the Bold>', ' 50% Wolf', 'A < B']) expect(tokenFace(token({ name })).name).toBe(name);
  });

  const entry: InitiativeEntry = { id: 'e', tokenId: 'heir', name: 'Brannoch %%SECRET%%', initiative: 12, initiativeModifier: 0, imagePath: '', isActive: true, isNPC: true, order: 0 };
  const initiative: InitiativeState = { ...createDefaultInitiativeState(), isActive: true, round: 1, entries: [entry] };

  it('is no part of a combatant\'s, in the list or on the banner of its turn', () => {
    const scene = { initiative, objects: { tokens: { heir: HEIR } } };
    const list = sharedInitiative({ state: { ...scene, initiativeTrackerOpen: true, mapPath: 'map.atlasmap' }, shown: true, showNames: true, rules: RULES, presets: [], art: () => null });
    expect(list?.combatants.map(({ name }) => name)).toEqual(['Brannoch']);
    expect(turnBannerOf(null, fightForPlayers(scene), scene.objects.tokens, { kind: 'players', showNames: true, mapShowsNameplates: false })?.title).toBe('Brannoch');
    expect(scene.initiative.entries[0]?.name).toBe('Brannoch %%SECRET%%');
  });

  it('is no part of who is asked to roll initiative', () => {
    const waiting = { ...initiative, isActive: false, round: 0, entries: [{ ...entry, isActive: false, initiative: 0, awaitingInitiative: true as const, asked: { id: 'ask' } }] } as unknown as InitiativeState;
    const state = { mapPath: 'map.atlasmap', initiative: waiting, objects: { tokens: { heir: HEIR } } };
    const asks = new InitiativeAsks({ getState: () => state, setState: () => undefined } as never, {
      mapLayers: () => null, atlas: () => ({ settings: { showNames: true, playersRollInitiative: true } }) as never, changed: () => undefined,
    });
    expect([...asks.shared().values()].flat()).toMatchObject([{ name: 'Brannoch' }]);
  });

  it('is no part of what a roll is for, nor of the numbers it names', () => {
    const armed = armedValues(['stealth'], new Map([['stealth', { label: 'Stealth %%SECRET%%', value: 2 }]]));
    expect(withArmedBonuses('1d20', armed)).toBe('1d20+2[Stealth]');
    expect(namedBareBonus('+4', 'Claw %%SECRET%%')).toBe('+4[Claw]');

    const sent: unknown[] = [];
    let announce: (result: DiceRollResult, origin: object) => void = () => undefined;
    const share = new RollShare({
      send: (body) => sent.push(body), showGmRolls: () => true, players: () => ['ana'], alias: () => 'alias',
      named: () => ({ shown: { ...tokenFace(token({ name: 'Heir' })), mapShowsNameplates: true }, to: null }),
    });
    share.start({ viewId: 'view', on: (_event: string, listener: typeof announce) => { announce = listener; }, off: () => undefined } as unknown as DiceSource);
    announce({
      id: 'r', timestamp: 0, formula: '1d20', modifiers: 0, total: 9, rolls: [{ die: 'd20', value: 9, max: 20 }],
      source: { type: 'statblock', tokenId: 'heir', abilityName: 'Claw %%SECRET%%' },
    } as unknown as DiceRollResult, { viewId: 'view', mapPath: 'map.atlasmap', tokenId: 'heir' });
    expect(sent).toMatchObject([{ t: 'roll', result: { source: { type: 'statblock', abilityName: 'Claw' } } }]);
  });

  it('is no part of a quest\'s title or rewards, nor is a reward that is nothing else', () => {
    const quest = { path: 'q.md', title: 'The heir %%SECRET%%', campaign: 'c', kind: 'main', status: 'open', experience: 100, rewards: ['A sword %%SECRET%%', '%%SECRET%%', 'Gold'] } as unknown as Parameters<typeof bookQuestOf>[0];
    expect(bookQuestOf(quest, 'id', { opening: '', images: [] })).toMatchObject({ title: 'The heir', rewards: ['A sword', 'Gold'] });
  });

  it('is no part of a pin\'s, named by its note', () => {
    expect(pinName({ notePath: 'Places/The Inn %%SECRET%%.md' })).toBe('The Inn');
  });

  it('is no part of a rest in the log', () => {
    const who = { id: 'heir', name: 'Brannoch %%SECRET%%' };
    const change = (character: typeof who, label: string): RestSummary['changes'][number] => ({ character, target: { kind: 'resource', key: 'x' }, label, from: 0, to: 1, rolls: [] });
    const skipped = [{ label: 'Rage %%SECRET%%' }] as unknown as RestSummary['skipped'];
    const record = restRecordOf({
      characterId: 'heir', characterName: who.name, notePath: 'Heir.md', button: { id: 'b', name: 'Long rest %%SECRET%%' }, picks: ['Tend %%SECRET%%'], text: '', skipped,
      changes: [change(who, 'Second Wind %%SECRET%%'), change({ id: 'ally', name: 'Kestrel %%SECRET%%' }, 'Action Surge <!-- SECRET -->')],
    });
    expect(record).toMatchObject({ character: 'Brannoch', button: 'Long rest', picks: ['Tend'], skipped: ['Rage'], changes: [{ label: 'Second Wind' }, { label: 'Action Surge', character: 'Kestrel' }] });
    expect(JSON.stringify(record)).not.toContain('SECRET');
  });

  it('is no part of a line of a book, nor of one in the log', () => {
    expect([clippedLine('Fails %%SECRET%%', 60), cutLine('Fails %%SECRET%%', 60), clippedLine('%%SECRET%%', 60), cutLine('<!-- SECRET -->', 60)]).toEqual(['Fails', 'Fails', null, null]);
    expect(clippedLine('Fails %%SECRET', 60)).toBe('Fails');
  });

  it('is no part of an item\'s words, in a book or in the log', () => {
    const words = 'Fine %%SECRET%%';
    const draw: LootDraw = { id: 'd', notePath: 'Items/Bow.md', source: [], name: words, type: words, rarity: words, price: words, description: words, properties: [{ id: 'p', label: words, value: words }] };
    for (const shown of [bookItemOf(draw, '0123456789abcdef01234567', 1), lootCardOf(draw)]) {
      expect(shown).toMatchObject({ name: 'Fine', type: 'Fine', rarity: 'Fine', price: 'Fine', description: 'Fine', properties: [{ label: 'Fine', value: 'Fine' }] });
      expect(JSON.stringify(shown)).not.toContain('SECRET');
    }
  });

  it('is no part of the name an ability is given by', () => {
    expect(readyAbility('Rage %%SECRET%%', {}, '').name).toBe('Rage');
  });
});
