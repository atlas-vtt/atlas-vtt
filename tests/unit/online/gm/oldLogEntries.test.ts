import { describe, expect, it } from 'vitest';
import { parseGmMessage, type GmMessage, type LogEntry, type SharedRoll } from '../../../../src/app/online/protocol/index.ts';
import { TableLog } from '../../../../src/app/online/gm/log/TableLog.ts';

/*
 * A table's log as Atlas 0.24.0 kept it: names and lines of statblocks, items and notes with the GM's comments in them.
 * Whoever joins is sent it, and an entry that changes goes out again.
 */
const MIRA = 'a'.repeat(20);
const TOM = 'b'.repeat(20);
const NOTED = '%%SECRET%%';
const ROLL: SharedRoll = { id: 'roll_1', timestamp: 1, formula: '1d20', modifiers: 0, total: 14, rolls: [{ die: 'd20', value: 14, max: 20 }], source: { type: 'statblock', abilityName: `Claw ${NOTED}` } };
const stamp = (id: number, who = 'gm', name = 'GM'): { id: string; at: number; who: string; name: string } => ({ id: id.toString(16).padStart(24, '0'), at: id, who, name });
const speaker = { name: `Goblin ${NOTED}`, token: null, art: null, ring: null };

const SAVED = {
  present: [MIRA],
  entries: [
    { ...stamp(10, MIRA, 'Mira'), kind: 'chat', text: 'and %%that%%' },
    { ...stamp(1), kind: 'roll', roll: ROLL, token: null, flavor: `Claw ${NOTED}`, speaker, request: { id: stamp(9).id, label: `Claw ${NOTED}` } },
    { ...stamp(2), kind: 'roll', roll: { ...ROLL, source: { type: 'statblock', abilityName: NOTED } }, token: null, flavor: NOTED, request: { id: stamp(9).id, label: NOTED }, namedFor: [MIRA] },
    { ...stamp(3), kind: 'loot', item: { name: `Bow ${NOTED}`, rarity: `Rare ${NOTED}`, type: NOTED, price: `5 ${NOTED}`, description: `Old. ${NOTED}`, properties: [{ label: `Trait ${NOTED}`, value: `Light ${NOTED}` }, { label: 'Curse', value: NOTED }] } },
    { ...stamp(4), kind: 'rest', character: `Brannoch ${NOTED}`, button: `Long rest ${NOTED}`, picks: [`Tend ${NOTED}`, NOTED], skipped: [`Rage ${NOTED}`, NOTED], restPlayers: [MIRA], changePlayers: [[], [TOM], []],
      changes: [{ label: NOTED, from: 0, to: 1 }, { label: `Hit points ${NOTED}`, from: 1, to: 2, character: `Kestrel ${NOTED}` }, { label: `Rage ${NOTED}`, from: 1, to: 2 }] },
    { ...stamp(5, MIRA, 'Mira'), kind: 'found', title: `The Inn ${NOTED}`, body: `Warm. ${NOTED}` },
    { ...stamp(6), kind: 'chat', text: 'Take it.', style: 'ic', speaker, reply: { id: stamp(3).id, who: 'gm', name: 'GM', preview: `Bow ${NOTED}` } },
    { ...stamp(7, MIRA, 'Mira'), kind: 'chat', text: 'I say %%this%% aloud', reply: { id: stamp(10).id, who: MIRA, name: 'Mira', preview: 'and %%that%%' } },
      { ...stamp(8, MIRA, 'Mira'), kind: 'post', title: `Rage ${NOTED}`, meta: `Action ${NOTED}`, body: `Angry. ${NOTED}` },
  ],
};

function table(saved: unknown): { readonly log: TableLog; sent(): GmMessage[] } {
  const sent: GmMessage[] = [];
  const log = new TableLog({
    send: (body) => void sent.push(body), clock: () => 0, now: () => 0, randomId: () => stamp(99).id, nameOf: (player) => (player === MIRA ? 'Mira' : 'Tom'), setTimer: () => 1, clearTimer: () => undefined, changed: () => undefined,
  }, saved);
  return { log, sent: () => sent.splice(0) };
}

const entriesIn = (sent: readonly GmMessage[]): LogEntry[] => sent.flatMap((body) => (body.t === 'log' ? body.entries : body.t === 'log-entry' ? [body.entry] : []));

describe('a log kept with the GM\'s comments in it', () => {
  it('reaches whoever joins without them, each entry one a page reads', () => {
    const { log, sent } = table(SAVED);
    for (const player of [MIRA, TOM]) {
      log.resend(player);
      const messages = sent();
      expect(JSON.stringify(messages)).not.toContain('SECRET');
      for (const body of messages) expect(parseGmMessage(JSON.parse(JSON.stringify(body)))).toEqual(body);
      expect(entriesIn(messages).map(({ kind }) => kind)).toEqual(SAVED.entries.map(({ kind }) => kind));
    }
  });

  it('keeps every word around them', () => {
    const { log, sent } = table(SAVED);
    log.resend(MIRA);
    const [, roll, unnamed, loot, rest, found, said, typed, post] = entriesIn(sent());
    expect(roll).toMatchObject({ roll: { source: { type: 'statblock', abilityName: 'Claw' } }, flavor: 'Claw', speaker: { name: 'Goblin' }, request: { label: 'Claw' } });
    expect(unnamed).toMatchObject({ roll: { source: { type: 'statblock' } }, request: { label: '1d20' } });
    expect(unnamed).not.toHaveProperty('flavor');
    expect(loot).toMatchObject({ item: { name: 'Bow', rarity: 'Rare', price: '5', description: 'Old.', properties: [{ label: 'Trait', value: 'Light' }] } });
    expect(rest).toMatchObject({ character: 'Brannoch', button: 'Long rest', picks: ['Tend'], skipped: ['Rage'], changes: [{ label: 'Hit points', character: 'Kestrel' }, { label: 'Rage' }] });
    expect(found).toMatchObject({ title: 'The Inn', body: 'Warm.' });
    expect(said).toMatchObject({ text: 'Take it.', speaker: { name: 'Goblin' }, reply: { preview: 'Bow' } });
    // What a player typed is theirs
    expect(typed).toMatchObject({ text: 'I say %%this%% aloud', reply: { preview: 'and %%that%%' } });
    expect(post).toMatchObject({ title: 'Rage', meta: 'Action', body: 'Angry.' });
  });

  it('gives each player the changes that are theirs, also where one before them goes', () => {
    const { log, sent } = table(SAVED);
    log.resend(TOM);
    expect(entriesIn(sent())[4]).toMatchObject({ changes: [{ label: 'Hit points', character: 'Kestrel' }] });
  });

  it.each<[string, object]>([
    ['an item', { kind: 'loot', item: { name: `Bow ${NOTED}`, properties: [] } }], ['a rest', { kind: 'rest', character: `Bow ${NOTED}`, button: 'Rest' }],
    ['something a player posted', { ...stamp(1, MIRA, 'Mira'), kind: 'post', title: `Bow ${NOTED}`, body: '' }],
  ])('quotes %s without them in an answer, kept or new, also once what it answers has left the log', (_what, quoted) => {
    const [answered, answer] = [{ ...stamp(1), ...quoted }, { ...stamp(2, TOM, 'Tom'), kind: 'chat', text: 'That?' }];
    const reply = { id: answered.id, who: answered.who, name: answered.name, preview: `Bow ${NOTED}` };
    for (const entries of [[answered, { ...answer, reply }], [{ ...answer, reply }]]) {
      const { log, sent } = table({ present: [MIRA, TOM], entries });
      log.resend(MIRA);
      log.resend();
      if (entries.length === 2) log.receive(MIRA, { t: 'chat', text: 'This?', reply: answered.id });
      const told = entriesIn(sent()).flatMap((entry) => (entry.kind === 'chat' ? [entry.reply?.preview ?? ''] : []));
      expect(told.length).toBeGreaterThanOrEqual(entries.length === 2 ? 3 : 2);
      expect(told.every((preview) => preview.startsWith('Bow') && !preview.includes('SECRET'))).toBe(true);
    }
  });

  it('is one a page reads where every pick, skipped line or label was nothing but a comment', () => {
    const entries = [
      { ...stamp(1), kind: 'rest', character: 'Brannoch', button: 'Rest', picks: [NOTED], changes: [], skipped: [NOTED], restPlayers: [MIRA] },
      { ...stamp(2), kind: 'roll', roll: { ...ROLL, formula: Array.from({ length: 40 }, () => '1d4').join('+') }, token: null, request: { id: stamp(9).id, label: NOTED } },
    ];
    const { log, sent } = table({ present: [], entries });
    log.resend(MIRA);
    const [body] = sent();
    expect(parseGmMessage(JSON.parse(JSON.stringify(body)))).toEqual(body);
    expect(entriesIn([body!]).map(({ kind }) => kind)).toEqual(['rest', 'roll']);
  });

  it('goes out without them when an entry changes, and stays in the GM\'s file as it was kept', () => {
    const { log, sent } = table(SAVED);
    const kept = JSON.stringify(log.saved().entries);
    expect(kept).toContain('SECRET');
    for (const { id } of SAVED.entries) log.react(id, '👍', true);
    const messages = sent();
    expect(entriesIn(messages).length).toBeGreaterThanOrEqual(SAVED.entries.length);
    expect(JSON.stringify(messages)).not.toContain('SECRET');
    for (const { id } of SAVED.entries) log.react(id, '👍', false);
    expect(JSON.stringify(log.saved().entries)).toBe(kept);
  });
});
