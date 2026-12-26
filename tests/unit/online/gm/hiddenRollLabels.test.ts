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
const BEN = 'b'.repeat(20);
const ART = new Map([['maps/cave.webp', new Uint8Array([1])]]);
const TOKENS: TokenEntity[] = [
  { ...token('hero', { x: 1 }), kind: 'character', name: 'Hero' },
  { ...token('assassin', { x: 2, isHidden: true }), kind: 'character', name: 'Assassin' },
];
/** What people type into the chat, with brackets of their own. */
const TYPED = ['Attack [[1d20+5]] = 17', '[House rule] DC = 15', 'Door [locked] is solid.', '- [x] kill orc', '100 [gp]', 'I roll 1d20 [Perception',
  'Sword [magic] (1d8)', 'Room [locked] - D2', 'PDF[draft]', 'Bloodfang[boss]', 'Meet at the old mill [bring rope] and wait there until dusk, then…',
  '1d20 - [House rule] critical fumbles drop your weapon unless you spend a hero point before your next turn starts and…', 'd20 - [House rule] wait…', '[House rule] 1d20 = 15', '1d20 [Perception] = 15'];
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

/** A table's log as an Atlas kept it, and what it sends since. */
function savedLog(entries: readonly unknown[]): { readonly log: TableLog; sent(): GmMessage[] } {
  const sent: GmMessage[] = [];
  const log = new TableLog({
    send: (body) => void sent.push(body), clock: () => 0, now: () => 0, randomId: () => '9'.repeat(24),
    nameOf: () => 'Ana', setTimer: () => 1, clearTimer: () => undefined, changed: () => undefined,
  }, { entries, present: [ANA] });
  return { log, sent: () => sent.splice(0) };
}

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
    const entry = rollEntry({ id: '0'.repeat(24), at: 1, who: 'gm', name: 'GM' }, { who: 'gm', roll: sharedRoll(statblockRoll('assassin')), token: 'c'.repeat(24), namedFor: [BEN], shared: true });
    expect(JSON.stringify(viewOf(entry, BEN))).toMatch(/Assassinate/);
    const ana = viewOf(entry, ANA);
    expect(JSON.stringify(ana)).not.toMatch(NAMES);
    expect(ana).toMatchObject({ token: null, roll: { modifiers: 6 } });
  });

  it('keeps what an older Atlas logged of it from players who join, and whole for the GM', () => {
    const roll = statblockRoll('assassin');
    const { source: _source, player: _player, ...rest } = roll;
    // As 0.24.0 logged it: the ability left out, the labels of its bonus kept.
    const saved = { id: '0'.repeat(24), at: 1, who: 'gm', name: 'GM', kind: 'roll', token: null, face: { name: 'Assassin', image: null }, roll: { ...rest, source: { type: 'statblock' } } };
    const { log, sent } = savedLog([saved]);
    log.resend(ANA);
    const told = sent();
    expect(entriesIn(told)).toHaveLength(1);
    expect(entriesIn(told)[0]).toMatchObject({ kind: 'roll', roll: { total: roll.total, modifiers: 6 } });
    expect(JSON.stringify(told)).not.toMatch(NAMES);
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

  it('is quoted without its names in the answers an older Atlas kept, and what players may read is quoted as it was', () => {
    const stamp = (id: number): object => ({ id: String(id).repeat(24), at: id, who: 'gm', name: 'GM' });
    const roll = { ...sharedRoll(statblockRoll('assassin')), source: { type: 'statblock' } };
    const answer = (id: number, to: number, preview: string): object => ({ ...stamp(id), kind: 'chat', text: 'Ouch.', reply: { id: String(to).repeat(24), who: 'gm', name: 'GM', preview } });
    const { log, sent } = savedLog([
      { ...stamp(1), kind: 'roll', token: null, roll },
      { ...stamp(2), kind: 'roll', token: 'c'.repeat(24), namedFor: [BEN], roll: sharedRoll(statblockRoll('assassin', '2d6[Sneak Attack]+3')) },
      { ...stamp(3), kind: 'roll', token: 'd'.repeat(24), roll: sharedRoll(statblockRoll('hero', '2d6[fire]')) },
      answer(4, 1, `${roll.formula} = ${roll.total}`),
      answer(5, 2, '2d6[Sneak Attack]+3 = 11'),
      answer(6, 3, '2d6[fire] = 8'),
      // Cut within a label; of a roll that has left the log, and of words somebody typed that have
      answer(7, 1, '1d20+4[Assassi…'),
      answer(8, 0, '1d20+4[Assassinate] = 17'),
      answer(9, 0, '1d20+4[Assassinate]+2[Shadow Strike]+…'),
      { ...answer(9, 0, '(2d6[Sneak Attack] + 3) * 2 = -4'), id: '90'.repeat(12) },
      // Cut after a space, within a label and within a parenthesis
      { ...answer(9, 0, '1d20 + 4[Assassinate] + 2[Proficiency] …'), id: '91'.repeat(12) },
      { ...answer(9, 0, '1d12+1d10+4[Assassinate]+2[Shadow Str…'), id: '92'.repeat(12) },
      { ...answer(9, 0, '(2d6[Sneak Attack]+3)*2+(1d8[Poison]…'), id: '93'.repeat(12) },
      { ...answer(9, 0, '1d4+1d4-20[Assassinate]-20[Sneak Attack]-2[Hex] = -…'), id: '94'.repeat(12) },
      { ...answer(9, 0, '1d4+1d4+(-4[Assassinate])+4[Night Veil]…'), id: '95'.repeat(12) },
      { ...answer(9, 0, '1d4+4[Hex]+(-2[Night…'), id: '96'.repeat(12) },
      ...TYPED.map((text, index) => ({ ...answer(8, 0, text), id: (index + 160).toString(16).repeat(12) })),
    ]);
    const quotes = (): (string | undefined)[] => entriesIn(sent()).flatMap((entry) => (entry.kind === 'chat' ? [entry.reply?.preview] : []));
    log.resend(ANA);
    expect(quotes()).toEqual([`1d20+4+2 = ${roll.total}`, '2d6+3 = 11', '2d6[fire] = 8', '1d20+4', '1d20+4 = 17', '1d20+4+2+…', '(2d6 + 3) * 2 = -4', '1d20 + 4 + 2 …', '1d12+1d10+4+2', '(2d6+3)*2+(1d8…', '1d4+1d4-20-20-2 = -…', '1d4+1d4+(-4)+4…', '1d4+4+(-2', ...TYPED]);
    log.react('4'.repeat(24), '👍', true);
    expect(quotes()).toEqual([`1d20+4+2 = ${roll.total}`]);
  });
});
