import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import { DEFAULT_DICE_RULES } from '../../../../src/app/gameSystems/diceRules';
import { parseGmMessage, parseSharedRoll, type GmMessage, type LogEntry, type SharedRoll } from '../../../../src/app/online/protocol/index.ts';
import type { DiceSource } from '../../../../src/app/online/gm/atlasDice.ts';
import { TableLog } from '../../../../src/app/online/gm/log/TableLog.ts';
import { viewOf } from '../../../../src/app/online/gm/log/logEntries.ts';
import { rollEntry } from '../../../../src/app/online/gm/log/logTypes.ts';
import { sharedRoll } from '../../../../src/app/online/gm/RollShare.ts';
import { TOKEN_INTERVAL_MS } from '../../../../src/app/online/gm/TokenShare.ts';
import { namedBareBonus, withArmedBonuses } from '../../../../src/app/statblocks/rollBonuses/bonusFormula';
import { completeFormula } from '../../../../src/app/tools/completeFormula';
import { rollDiceFormula } from '../../../../src/app/tools/DiceTool';
import type { DiceRollOrigin } from '../../../../src/app/types/diceRollOrigin';
import type { DiceRollResult } from '../../../../src/app/types/diceTypes';
import type { TokenEntity } from '../../../../src/app/types';
import { sceneState, shareHarness, token, tokenLists, type ShareHarness } from './shareHarness.ts';

const VIEW = 'view-1';
const ANA = 'a'.repeat(20);
const ART = new Map([['maps/cave.webp', new Uint8Array([1])]]);
const TOKENS: TokenEntity[] = [
  { ...token('hero', { x: 1 }), kind: 'character', name: 'Hero' },
  { ...token('assassin', { x: 2, isHidden: true }), kind: 'character', name: 'Assassin' },
];
const NAMES = /Assassinate|Sneak|Proficiency|Assassin/;

/**
 * A statblock's roll as Atlas throws it: the bare bonus `+4` of Assassinate named after it, Proficiency
 * armed, completed with the set's dice; or a written formula with a label of its own.
 */
function statblockRoll(tokenId: string, written?: string): DiceRollResult {
  const formula = written ?? completeFormula(withArmedBonuses(namedBareBonus('+4', 'Assassinate') ?? '', [{ id: 'prof', label: 'Proficiency', value: 2 }]), DEFAULT_DICE_RULES);
  const text = typeof formula === 'string' ? formula : formula.ok ? formula.formula : '';
  const result = rollDiceFormula(text, DEFAULT_DICE_RULES, { random: () => 0.5, rollId: () => 'roll_1', roller: () => 'GM', onFormulaError: () => undefined });
  if (result === null) throw new Error(`does not roll: ${text}`);
  return { ...result, timestamp: 1, source: { type: 'statblock', tokenId, statblockPath: 'Bestiary/Assassin.md', tokenName: 'Assassin', abilityName: 'Assassinate' } };
}

async function table(): Promise<ShareHarness & { readonly bus: EventEmitter }> {
  const state = sceneState({ objects: { ...sceneState().objects, tokens: Object.fromEntries(TOKENS.map((entry) => [entry.id, entry])) } });
  const share = shareHarness(state, ART);
  const bus = new EventEmitter();
  const dice: DiceSource = { viewId: VIEW, rollDice: () => null, rules: () => DEFAULT_DICE_RULES, on: (event, listener) => bus.on(event, listener), off: (event, listener) => bus.off(event, listener) };
  share.dice = dice;
  share.settings = { ...share.settings, showDiceRolls: true };
  share.share.start();
  await share.set(state);
  await share.advance(TOKEN_INTERVAL_MS);
  expect(tokenLists(share.sent).length).toBeGreaterThan(0);
  return Object.assign(share, { bus });
}

const origin = (tokenId: string): DiceRollOrigin => ({ viewId: VIEW, mapPath: sceneState().mapPath ?? '', tokenId });
const rollsSent = (sent: ShareHarness['sent']): SharedRoll[] => sent.flatMap(({ body }) => (body.t === 'roll' ? [body.result] : []));

/** The GM's table log, which Ana has joined, taking what the share logs. */
function tableLog(): { readonly log: TableLog; sent(): GmMessage[] } {
  const sent: GmMessage[] = [];
  let id = 0;
  const log = new TableLog({
    send: (body) => void sent.push(body), clock: () => 0, now: () => 0, randomId: () => (id++).toString(16).padStart(24, '0'),
    nameOf: (player) => (player === ANA ? 'Ana' : null), setTimer: () => 1, clearTimer: () => undefined, changed: () => undefined,
  });
  log.welcome([{ id: ANA, name: 'Ana' }]);
  sent.length = 0;
  return { log, sent: () => sent.splice(0) };
}

const entriesIn = (sent: readonly GmMessage[]): LogEntry[] => sent.flatMap((body) => (body.t === 'log' ? body.entries : body.t === 'log-entry' ? [body.entry] : []));

describe('a roll of a creature players do not see, at an online table', () => {
  it('tells them its dice and total, and none of the names its statblock gave it', async () => {
    const gm = await table();
    const rolled = statblockRoll('assassin');
    expect(rolled.formula).toMatch(/Assassinate/);
    gm.bus.emit('dice-rolled', rolled, origin('assassin'));
    gm.bus.emit('dice-rolled', statblockRoll('assassin', '2d6[Sneak Attack]+3'), origin('assassin'));
    const [bonus, dice] = rollsSent(gm.sent);
    expect(JSON.stringify(rollsSent(gm.sent))).not.toMatch(NAMES);
    expect(bonus).toMatchObject({ total: rolled.total, modifiers: 6, source: { type: 'statblock' } });
    expect(bonus).not.toHaveProperty('namedModifiers');
    expect(dice?.rolls.every((die) => die.label === undefined)).toBe(true);
    for (const roll of [bonus, dice]) expect(parseSharedRoll(JSON.parse(JSON.stringify(roll)))).toEqual(roll);
  });

  it('names everything for a creature they see', async () => {
    const gm = await table();
    gm.bus.emit('dice-rolled', statblockRoll('hero'), origin('hero'));
    gm.bus.emit('dice-rolled', statblockRoll('hero', '2d6[Sneak Attack]+3'), origin('hero'));
    const [bonus, dice] = rollsSent(gm.sent);
    expect(bonus).toMatchObject({ formula: '1d20+4[Assassinate]+2[Proficiency]', namedModifiers: [{ label: 'Assassinate', value: 4 }, { label: 'Proficiency', value: 2 }] });
    expect(dice?.rolls.map((die) => die.label)).toEqual(['Sneak Attack', 'Sneak Attack']);
  });

  it('stays whole in the GM\'s log, and its line and history tell players nothing more than the roll did', async () => {
    const gm = await table();
    gm.bus.emit('dice-rolled', statblockRoll('assassin'), origin('assassin'));
    const { log, sent } = tableLog();
    for (const logged of gm.logged) log.rolled(logged);
    const gmEntry = log.entries().at(-1);
    expect(gmEntry).toMatchObject({ kind: 'roll', roll: { formula: '1d20+4[Assassinate]+2[Proficiency]', source: { abilityName: 'Assassinate' } }, face: { name: 'Assassin' } });
    log.resend(ANA);
    const told = sent();
    // Its line as it was logged, then the history Ana is sent again
    expect(entriesIn(told).filter((entry) => entry.kind === 'roll')).toHaveLength(2);
    expect(JSON.stringify(told)).not.toMatch(NAMES);
    for (const body of told) expect(parseGmMessage(JSON.parse(JSON.stringify(body)))).toEqual(body);
  });

  it('names it only to the players whose picture shows the creature', () => {
    const ben = 'b'.repeat(20);
    const entry = rollEntry({ id: '0'.repeat(24), at: 1, who: 'gm', name: 'GM' }, { who: 'gm', roll: sharedRoll(statblockRoll('assassin')), token: 'c'.repeat(24), namedFor: [ben], shared: true });
    expect(JSON.stringify(viewOf(entry, ben))).toMatch(/Assassinate/);
    const ana = viewOf(entry, ANA);
    expect(JSON.stringify(ana)).not.toMatch(NAMES);
    expect(ana).toMatchObject({ token: null, roll: { modifiers: 6 } });
  });

  it('keeps what an older Atlas logged of it from players who join, and whole for the GM', () => {
    const roll = statblockRoll('assassin');
    const { source: _source, player: _player, ...rest } = roll;
    // As 0.24.0 logged it: the ability left out, the labels of its bonus kept.
    const saved = { id: '0'.repeat(24), at: 1, who: 'gm', name: 'GM', kind: 'roll', token: null, face: { name: 'Assassin', image: null }, roll: { ...rest, source: { type: 'statblock' } } };
    const sent: GmMessage[] = [];
    const log = new TableLog({
      send: (body) => void sent.push(body), clock: () => 0, now: () => 0, randomId: () => '1'.repeat(24),
      nameOf: () => 'Ana', setTimer: () => 1, clearTimer: () => undefined, changed: () => undefined,
    }, { entries: [saved], present: [] });
    log.resend(ANA);
    expect(entriesIn(sent)).toHaveLength(1);
    expect(entriesIn(sent)[0]).toMatchObject({ kind: 'roll', roll: { total: roll.total, modifiers: 6 } });
    expect(JSON.stringify(sent)).not.toMatch(NAMES);
    expect(log.entries()[0]).toMatchObject({ roll: { formula: '1d20+4[Assassinate]+2[Proficiency]' } });
  });

  it('is quoted without its names by a reply everyone reads', async () => {
    const gm = await table();
    gm.bus.emit('dice-rolled', statblockRoll('assassin'), origin('assassin'));
    const { log, sent } = tableLog();
    for (const logged of gm.logged) log.rolled(logged);
    sent();
    const quoted = log.entries().at(-1)?.id ?? '';
    expect(await log.say({ text: 'Ouch.', reply: quoted })).toBeNull();
    const reply = entriesIn(sent()).find((entry) => entry.kind === 'chat');
    expect(reply).toMatchObject({ reply: { id: quoted } });
    expect(JSON.stringify(reply)).not.toMatch(NAMES);
  });
});
