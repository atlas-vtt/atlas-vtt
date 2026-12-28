import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseGmMessage, type AbilityComponent, type AbilityEntry } from '../../../../src/app/online/protocol/index.ts';
import { BOOK_POLL_MS, REFUSAL_BOOK_MS } from '../../../../src/app/online/gm/book/BookShare.ts';
import { BookShelf } from '../../../../src/app/online/gm/book/BookShelf.ts';
import { setStatblockGate } from '../../../../src/app/online/gm/book/statblockGate.ts';
import type { StatblockTemplate, TemplateBlock, TemplateField } from '../../../../src/app/statblocks/model/templateTypes';
import { workspace } from './fakeTable.ts';
import { ANA, BEN, cave, openTable } from './bookTableHarness.ts';
import { advanceSettled as advance } from './settled.ts';
import { propertiesOf, StatblockNotes, templateOf } from './statblockNotes.ts';

vi.mock('../../../../src/app/online/gm/gmMarks.ts', () => ({
  GmMarks: class {
    source(): null {
      return null;
    }
    showPlayers(): void {}
    showPlayerCursors(): void {}
    showPlayerStrokes(): void {}
    dispose(): void {}
  },
}));
vi.mock('../../../../src/app/online/gm/atlasLighting.ts', async (original) => ({ ...(await original<typeof import('../../../../src/app/online/gm/atlasLighting.ts')>()), accentColour: () => '#112233' }));

/** Players spending an ability's own uses, sorting their abilities and moving them between tabs, at a running table over a real note. */

const PATH = 'Characters/Brannoch.md';
const entries = (key: string, label: string, shape: TemplateField['entry'] = {}): TemplateField => ({ key, label, type: 'entries', entry: { counters: true, ...shape } });
const FIELDS: TemplateField[] = [
  { key: 'name', label: 'Name', type: 'text' }, { key: 'image', label: 'Token art', type: 'image' },
  entries('actions', 'Actions'), entries('spells', 'Spells', { textKey: 'text' }), { key: 'secrets', label: 'Secrets', type: 'entries' },
];
const tab = (id: string, heading: string, field: string): TemplateBlock => ({ id, type: 'section', heading, blocks: [{ id: `${id}l`, type: 'entries', field }] });
const BLOCKS: TemplateBlock[] = [
  { id: 'tabs0001', type: 'tabs', blocks: [tab('tab00001', 'Actions', 'actions'), tab('tab00002', 'Spells', 'spells')] },
  { id: 'other001', type: 'entries', field: 'secrets' },
];
const TEMPLATE: StatblockTemplate = { ...templateOf(FIELDS, BLOCKS), recovery: [{ id: 'short', name: 'Short rest', rules: [] }] };
const ACTIONS = [
  { name: 'Cleave', desc: 'Hits twice.' },
  { name: 'Action Surge', desc: 'One more action.', counter: { max: 2, used: 0, reset: 'short' }, page: 72 },
  { name: 'Parry', desc: 'Not today.' },
];
const NOTE = `---
statblock: true
atlas-template: ${TEMPLATE.id}
name: Brannoch
actions:
  - name: Cleave
    desc: Hits twice.
  - name: Action Surge
    desc: One more action.
    counter:
      max: 2
      used: 0
      reset: short
    page: 72
  - name: Parry
    desc: Not today.
spells:
  - name: Light
    text: It glows.
secrets:
  - name: Heir
    desc: Of the old king.
---
Body.
`;

describe('a player keeping their abilities in order', () => {
  let notes: StatblockNotes;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] });
    vi.stubGlobal('window', globalThis);
    workspace.leaves = [];
    workspace.presented = null;
    notes = new StatblockNotes().install();
    notes.put(PATH, TEMPLATE, NOTE);
  });

  afterEach(async () => {
    await advance(0);
    setStatblockGate(null);
    workspace.assets = null;
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  async function table(): Promise<{ send: (body: Record<string, unknown>) => Promise<void>; list: (name: string) => readonly AbilityEntry[]; key: (name: string) => string; component: () => AbilityComponent; stop: () => void }> {
    const opened = await openTable(new BookShelf(), [{ id: ANA, name: 'Ana' }, { id: BEN, name: 'Ben' }]);
    opened.tab.store.set(cave({ brannoch: { statblockPath: PATH } }));
    await advance(REFUSAL_BOOK_MS);
    const component = (): AbilityComponent => {
      const last = opened.pages.of(ANA).since(new Map()).filter(({ t }) => t === 'book-statblock').at(-1);
      const read = last === undefined ? null : parseGmMessage(last);
      if (read?.t !== 'book-statblock' || read.statblock === null) throw new Error('no statblock');
      return read.statblock.abilities[0]!;
    };
    const list = (name: string): readonly AbilityEntry[] => component().tabs.find((each) => each.list === name)?.entries ?? [];
    return {
      send: async (body) => {
        opened.from(ANA, { t: 'book-ability', ...body });
        await advance(BOOK_POLL_MS);
      },
      list, component,
      key: (name) => [...list('actions'), ...list('spells')].find((entry) => entry.name === name)?.key ?? 'gone',
      stop: () => opened.online.stop(),
    };
  }

  const names = (list: string): unknown[] => (propertiesOf(notes.text(PATH))[list] as { name: string }[]).map(({ name }) => name);

  it('sends an ability\'s uses with it, and spends one in the note while its key stays', async () => {
    const { send, list, key, component, stop } = await table();
    expect(component().counters).toBe(true);
    expect(list('actions')[1]?.counter).toEqual({ name: 'Action Surge', max: 2, used: 0, reset: 'short', regain: null });
    const surge = key('Action Surge');
    await send({ op: 'use', list: 'actions', key: surge, used: 1 });
    expect(notes.text(PATH)).toBe(NOTE.replace('used: 0', 'used: 1'));
    expect(key('Action Surge')).toBe(surge);
    await send({ op: 'use', list: 'actions', key: surge, used: 3 });
    await send({ op: 'use', list: 'actions', key: key('Parry'), used: 1 });
    expect(notes.text(PATH)).toBe(NOTE.replace('used: 0', 'used: 1'));
    stop();
  });

  it('puts an ability elsewhere in its list, first and last included', async () => {
    const { send, key, stop } = await table();
    await send({ op: 'move', list: 'actions', key: key('Parry'), to: 'actions', after: null });
    expect(names('actions')).toEqual(['Parry', 'Cleave', 'Action Surge']);
    await send({ op: 'move', list: 'actions', key: key('Parry'), to: 'actions', after: key('Action Surge') });
    expect(names('actions')).toEqual(['Cleave', 'Action Surge', 'Parry']);
    expect(propertiesOf(notes.text(PATH)).actions).toEqual(ACTIONS);
    stop();
  });

  it('moves an ability to another tab with everything it holds, under that list\'s keys', async () => {
    const { send, key, stop } = await table();
    await send({ op: 'move', list: 'actions', key: key('Action Surge'), to: 'spells', after: key('Light') });
    expect(names('actions')).toEqual(['Cleave', 'Parry']);
    expect(propertiesOf(notes.text(PATH)).spells).toEqual([{ name: 'Light', text: 'It glows.' }, { name: 'Action Surge', text: 'One more action.', counter: { max: 2, used: 0, reset: 'short' }, page: 72 }]);
    stop();
  });

  it('refuses a move to a list of another component, after an ability that is gone, and of one that is gone', async () => {
    const { send, key, stop } = await table();
    await send({ op: 'move', list: 'actions', key: key('Cleave'), to: 'secrets', after: null });
    await send({ op: 'move', list: 'actions', key: key('Cleave'), to: 'spells', after: '0~0' });
    await send({ op: 'move', list: 'actions', key: '0~0', to: 'spells', after: null });
    expect(notes.text(PATH)).toBe(NOTE);
    stop();
  });

  it('loses no ability where the GM changed the list it goes to in the same moment', async () => {
    const { send, key, stop } = await table();
    const surge = key('Action Surge');
    const light = key('Light');
    notes.put(PATH, TEMPLATE, NOTE.replace('It glows.', 'It glows brightly.'));
    await send({ op: 'move', list: 'actions', key: surge, to: 'spells', after: light });
    expect([...names('actions'), ...names('spells')].filter((name) => name === 'Action Surge')).toHaveLength(1);
    stop();
  });

  it('takes the uses a player gives an ability, keeps those spent, and refuses a rest the template has not', async () => {
    const { send, key, stop } = await table();
    await send({ op: 'use', list: 'actions', key: key('Action Surge'), used: 2 });
    const entry = { name: 'Action Surge', text: 'One more action.', parts: {} };
    await send({ op: 'edit', list: 'actions', key: key('Action Surge'), entry: { ...entry, counter: { max: 1, reset: 'long' } } });
    expect(notes.text(PATH)).toContain('max: 2');
    await send({ op: 'edit', list: 'actions', key: key('Action Surge'), entry: { ...entry, counter: { max: 1, reset: null } } });
    expect(propertiesOf(notes.text(PATH)).actions).toMatchObject([{}, { counter: { max: 1, used: 1 }, page: 72 }, {}]);
    await send({ op: 'edit', list: 'actions', key: key('Action Surge'), entry });
    expect(propertiesOf(notes.text(PATH)).actions).toMatchObject([{}, { counter: { max: 1, used: 1 } }, {}]);
    await send({ op: 'edit', list: 'actions', key: key('Action Surge'), entry: { ...entry, counter: null } });
    expect(notes.text(PATH)).not.toContain('counter');
    stop();
  });

  /** The same note as someone keeps it by hand: comments, quotes and a list on one line, two abilities alike, and a list nothing stands in yet. */
  const CLEAVE = `  # Taught by her father
  - name: "Cleave" # signature move
    desc: >-
      Hits
      twice.
`;
  const SURGE = `  - name: 'Action Surge'
    desc: One more action.
    counter: { max: 2,  used: 0, reset: short } # as we agreed
    page: 72 # of the book
`;
  const STRIKES = `  - name: Strike # with the sword
  - name: Strike # with the axe
`;
  const written = (actions: string, spells: string): string => `---
statblock: true
atlas-template: ${TEMPLATE.id}
name:   "Brannoch"   # the Bold
actions: # by use
${actions}spells: # none yet
${spells}secrets:
- {name: Heir}
---
Body.
`;

  it('writes the one number of a use into a note kept by hand', async () => {
    const note = written(CLEAVE + SURGE + STRIKES, '');
    notes.put(PATH, TEMPLATE, note);
    const { send, key, stop } = await table();
    await send({ op: 'use', list: 'actions', key: key('Action Surge'), used: 1 });
    expect(notes.text(PATH)).toBe(note.replace('used: 0', 'used: 1'));
    stop();
  });

  it('moves an ability\'s own lines, within its list and to one nothing stands in, and back', async () => {
    const note = written(CLEAVE + SURGE + STRIKES, '');
    notes.put(PATH, TEMPLATE, note);
    const { send, key, stop } = await table();
    await send({ op: 'move', list: 'actions', key: key('Action Surge'), to: 'actions', after: null });
    expect(notes.text(PATH)).toBe(written(SURGE + CLEAVE + STRIKES, ''));
    await send({ op: 'move', list: 'actions', key: key('Cleave'), to: 'spells', after: null });
    expect(notes.text(PATH)).toBe(written(SURGE + STRIKES, CLEAVE.replace('desc:', 'text:')));
    await send({ op: 'move', list: 'spells', key: key('Cleave'), to: 'actions', after: key('Action Surge') });
    expect(propertiesOf(notes.text(PATH))).toEqual(propertiesOf(written(SURGE + CLEAVE + STRIKES, '').replace('spells:', 'spells: []')));
    expect(notes.text(PATH)).toContain(CLEAVE);
    stop();
  });

  it('keeps both of two abilities alike, moved to where a third stands and after one another', async () => {
    notes.put(PATH, TEMPLATE, written(STRIKES, '  - name: Strike # from afar\n'));
    const { send, list, stop } = await table();
    const [first, second] = list('actions');
    await send({ op: 'move', list: 'actions', key: second!.key, to: 'spells', after: null });
    expect(notes.text(PATH)).toBe(written('  - name: Strike # with the sword\n', '  - name: Strike # with the axe\n  - name: Strike # from afar\n'));
    // Each list counts its own: the first of both has one key
    expect(list('spells')[0]!.key).toBe(first!.key);
    await send({ op: 'move', list: 'actions', key: first!.key, to: 'spells', after: list('spells')[0]!.key });
    expect(notes.text(PATH)).toContain('spells: # none yet\n  - name: Strike # with the axe\n  - name: Strike # with the sword\n  - name: Strike # from afar\n');
    stop();
  });

  it.each([
    ['changed the ability', (note: string) => note.replace('page: 72', 'page: 80')],
    ['took the ability away', (note: string) => note.replace(SURGE, '')],
    ['spent a use of it', (note: string) => note.replace('used: 0', 'used: 1')],
  ])('refuses a move whole where the GM %s in the same moment', async (_what, change) => {
    const note = written(CLEAVE + SURGE, '');
    notes.put(PATH, TEMPLATE, note);
    const { send, key, stop } = await table();
    const surge = key('Action Surge');
    // The note is written before Obsidian has read it again
    notes.corrupt(PATH, change(note));
    await send({ op: 'move', list: 'actions', key: surge, to: 'spells', after: null });
    expect(notes.text(PATH)).toBe(change(note));
    stop();
  });

  it('moves an ability though the GM changed another in the same moment, whose change stays', async () => {
    const note = written(CLEAVE + SURGE + STRIKES, '');
    notes.put(PATH, TEMPLATE, note);
    const { send, key, stop } = await table();
    const surge = key('Action Surge');
    notes.corrupt(PATH, note.replace('twice.', 'thrice.'));
    await send({ op: 'move', list: 'actions', key: surge, to: 'spells', after: null });
    expect(notes.text(PATH)).toBe(written(CLEAVE.replace('twice.', 'thrice.') + STRIKES, SURGE.replace('desc:', 'text:')));
    stop();
  });

  it('writes no use and no move into a list that holds a comment of the GM\'s, and shows its player none of it', async () => {
    const note = written(CLEAVE + SURGE.replace('One more action.', 'One more action. %% cursed %%'), '');
    notes.put(PATH, TEMPLATE, note);
    const { send, list, key, stop } = await table();
    expect(JSON.stringify(list('actions'))).not.toContain('cursed');
    await send({ op: 'use', list: 'actions', key: key('Action Surge'), used: 1 });
    await send({ op: 'move', list: 'actions', key: key('Action Surge'), to: 'spells', after: null });
    expect(notes.text(PATH)).toBe(note);
    stop();
  });
});
