import { describe, expect, it } from 'vitest';
import { NO_SCENE, parseGmMessage, type GmMessage } from '../../../../src/app/online/protocol/index.ts';
import { OffMapRolls } from '../../../../src/app/online/gm/offMap/OffMapRolls.ts';
import type { LoggedRoll } from '../../../../src/app/online/gm/log/logTypes.ts';
import { gmRoll } from '../../../../src/app/online/gm/log/gmRolls.ts';
import type { TableLog } from '../../../../src/app/online/gm/log/TableLog.ts';
import { BUILT_IN_DICE_SETS } from '../../../../src/app/gameSystems/builtInDiceSets';
import { setRoll } from '../../../../src/app/gameSystems/diceSets';

/** Rolls at a table whose GM shares no scene. */

const POWER = BUILT_IN_DICE_SETS.find((set) => setRoll(set.dice) === '2d10')!;
const D20 = BUILT_IN_DICE_SETS.find((set) => setRoll(set.dice) === '1d20' && set.advantage !== undefined)!;
const ANA = 'anaanaanaanaanaanaan';
const BEN = 'benbenbenbenbenbenbe';

function table(): { thrown: string[]; rolls: OffMapRolls; sent: { to: string | undefined; body: GmMessage }[]; logged: LoggedRoll[]; log: TableLog } {
  const sent: { to: string | undefined; body: GmMessage }[] = [];
  const logged: LoggedRoll[] = [];
  const thrown: string[] = [];
  let id = 0;
  const log = { rolled: (roll: LoggedRoll) => logged.push(roll) > 0, requestOf: () => null } as unknown as TableLog;
  const rolls = new OffMapRolls({
    send: (body, to) => void sent.push({ to, body }),
    players: () => [ANA, BEN],
    character: (player) => (player === ANA ? { sheet: { name: 'Mira', art: null, ring: null, resources: [] }, imagePath: 'Tokens/mira.png', statblockPath: 'Mira.md' } : null),
    rules: () => D20,
    setOf: (path) => (path === 'Mira.md' ? POWER : undefined),
    request: () => null, logged: (roll) => void logged.push(roll), thrown: ({ formula, source }) => void thrown.push(`${formula} ${source?.tokenName ?? '-'}`), now: () => id * 10_000, randomId: () => (id += 1).toString(16).padStart(24, '0'),
  });
  return { rolls, sent, logged, log, thrown };
}
const roll = (more: Record<string, unknown> = {}): Record<string, unknown> => ({ t: 'roll', scene: NO_SCENE, formula: '1d20+5', token: null, ...more });
const bodies = (sent: { body: GmMessage }[], kind: string): GmMessage[] => sent.map(({ body }) => body).filter(({ t }) => t === kind);

describe('dice while no scene is shared', () => {
  it('roll for everyone and into the log, named for what they are, and the GM\'s log says whose character it was', () => {
    const { rolls, sent, logged } = table();
    expect(rolls.receive(ANA, roll({ flavor: 'Longsword' }))).toBe(true);
    const [shown] = sent;
    expect(shown).toMatchObject({ to: undefined, body: { t: 'roll', who: ANA, token: null, result: { formula: '1d20+5', source: { abilityName: 'Longsword' } } } });
    expect(parseGmMessage(JSON.parse(JSON.stringify(shown?.body)))).not.toBeNull();
    expect(JSON.stringify(sent)).not.toContain('Mira');
    expect(logged).toMatchObject([{ who: ANA, token: null, shared: true, face: { name: 'Mira', image: 'Tokens/mira.png' } }]);
  });

  it('take a bonus with the dice of the character\'s template, else the campaign\'s', () => {
    const { rolls, sent } = table();
    rolls.receive(ANA, roll({ formula: '+2' }));
    rolls.receive(BEN, roll({ formula: '+2' }));
    const formulas = bodies(sent, 'roll').map((body) => (body.t === 'roll' ? body.result.formula : ''));
    expect(formulas[0]).toBe('2d10+2');
    expect(formulas[1]).toBe('1d20+2');
  });

  it('refuse what a shared scene refuses: no dice, another scene, a private roll goes to its roller alone', () => {
    const { rolls, sent, logged } = table();
    rolls.receive(BEN, roll({ formula: '3' }));
    rolls.receive(BEN, roll({ scene: 'a'.repeat(24) }));
    rolls.receive(BEN, roll({ mode: 'self' }));
    expect(sent.map(({ to, body }) => [to, body.t, body.t === 'roll-refused' ? body.reason : ''])).toEqual([[BEN, 'roll-refused', 'formula'], [BEN, 'roll-refused', 'scene'], [BEN, 'roll', '']]);
    expect(logged).toMatchObject([{ who: BEN, mode: 'self', to: [BEN], token: null }]);
    expect(rolls.receive(BEN, { t: 'laser' })).toBe(false);
  });

  it.each(['self', 'gm'] as const)('show a private roll (%s) to its roller though they play a character, which is no token of a map', (mode) => {
    const { rolls, sent, logged } = table();
    rolls.receive(ANA, roll({ mode }));
    expect(sent.map(({ to }) => to)).toEqual([ANA]);
    expect(parseGmMessage(JSON.parse(JSON.stringify(sent[0]?.body)))).toMatchObject({ t: 'roll', who: ANA, token: null, result: { formula: '1d20+5' } });
    expect(logged).toMatchObject([{ who: ANA, mode, token: null, face: { name: 'Mira' } }]);
  });

  it('are thrown on the GM\'s screen under the character\'s name where they are rolled in the open', () => {
    const { rolls, thrown } = table();
    rolls.receive(ANA, roll());
    rolls.receive(ANA, roll({ mode: 'gm' }));
    rolls.receive(BEN, roll());
    expect(thrown).toEqual(['1d20+5 Mira', '1d20+5 -']);
  });

  it('are told to each player once, and again to one who comes back', () => {
    const { rolls, sent } = table();
    rolls.tell();
    rolls.tell();
    rolls.forget(ANA);
    rolls.tell();
    expect(sent.map(({ to }) => to)).toEqual([ANA, BEN, ANA]);
    expect(parseGmMessage(sent[1]?.body)).toEqual({ t: 'table-dice', dice: { dice: [{ count: 1, sides: 20 }], sides: ['advantage', 'disadvantage'] } });
  });

  it('roll the GM\'s own from the log, for all or in private', async () => {
    const { rolls, sent, logged, log } = table();
    expect(await gmRoll({ formula: '2d6', mode: 'public' }, log, rolls, null)).toBeNull();
    expect(await gmRoll({ formula: '2d6', mode: 'self' }, log, rolls, null)).toBeNull();
    expect(bodies(sent, 'roll')).toHaveLength(1);
    expect(logged.map(({ who, mode }) => [who, mode])).toEqual([['gm', undefined], ['gm', 'self']]);
  });
});
