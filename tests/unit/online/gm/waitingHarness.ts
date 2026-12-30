import { DEFAULT_BOOK_SLOTS, heldInBook, sheetBase, sheetItemKeys, writeBase, type PlayerBookMessage, type SheetRaw, type HandedWrite } from '../../../../src/app/online/protocol/index.ts';
import { characterSign } from '../../../../src/app/online/gm/book/bookSheet.ts';
import { EMPTY_BOOK, type StoredBook } from '../../../../src/app/online/gm/book/bookStore.ts';
import { ownBookOf } from '../../../../src/app/online/gm/book/playerWritings.ts';
import type { StatblockTemplate, TemplateBlock, TemplateField } from '../../../../src/app/statblocks/model/templateTypes';
import { ANA, BEN, BRANNOCH, MIRA } from './bookTableHarness.ts';
import { propertiesOf, templateOf } from './statblockNotes.ts';

/*
 * Mira, Ben's character, with a statblock note and a book of her own in the campaign's file, and what Ben changed
 * in his saved book while no table was open: one write of every kind a page makes ready, each stamped as a page
 * stamps it, on what his saved book showed him.
 */

export const PLAYERS = [{ id: ANA, name: 'Ana' }, { id: BEN, name: 'Ben' }];
export const OWNERS = { [BRANNOCH]: ANA, [MIRA]: BEN };
export const MIRA_PATH = 'Characters/Mira.md';
export const MIRA_BOOK = 'lib-mira';
export const HEROES = { brannoch: { assetId: 'lib-brannoch' }, mira: { assetId: MIRA_BOOK, statblockPath: MIRA_PATH } };
export const BEN_DEVICE = 'b0b0b0b0';
export const ANA_DEVICE = '0a1b2c3d';
export const PLOT = 'Mira is the heir.';

const FIELDS: TemplateField[] = [
  { key: 'name', label: 'Name', type: 'text' },
  { key: 'speed', label: 'Speed', type: 'text' },
  { key: 'plot', label: 'Plot', type: 'text' },
  { key: 'tags', label: 'Tags', type: 'list' },
  { key: 'actions', label: 'Actions', type: 'entries', entry: {} },
];
const BLOCKS: TemplateBlock[] = [
  { id: 'speed001', type: 'stat', field: 'speed', look: 'run-in' },
  { id: 'plot0001', type: 'stat', field: 'plot', look: 'run-in' },
  { id: 'tags0001', type: 'tags', field: 'tags', look: 'chips' },
  { id: 'list0001', type: 'entries', field: 'actions' },
];
export const TEMPLATE: StatblockTemplate = { ...templateOf(FIELDS, BLOCKS), players: { plot: 'hidden' } };
export const NOTE = `---\nstatblock: true\natlas-template: ${TEMPLATE.id}\nname: Mira\nspeed: 30 ft.\nplot: ${PLOT}\ntags:\n  - Brave\nactions:\n  - name: Cleave\n    desc: Hits twice.\n---\nWhat only the GM reads of Mira.\n`;

export const NOTE_ID = '1'.repeat(24);
export const PIN_ID = '2'.repeat(24);
export const ITEM_ID = '3'.repeat(24);
export const SLOT_ID = '4'.repeat(24);
const GONE_ITEM = '5'.repeat(24);
const [CLEAVE = ''] = sheetItemKeys([{ name: 'Cleave', desc: 'Hits twice.' }]);

/** The books as the campaign's file holds them before the table opens: Mira's purse, and Ben's own book, empty. */
export function filedAtStart(): Map<string, StoredBook> {
  return new Map([[MIRA_BOOK, { ...EMPTY_BOOK, purse: [{ name: 'Gold', amount: 10 }] }]]);
}

/** Mira's sign, which a page holds her book by (`BookCharacter.who`). */
const WHO = characterSign(MIRA_BOOK);
/** A write of a note or pin of Ben's own, stamped on a book that does not hold it yet. */
const own = (edit: object): object => ({ ...edit, on: writeBase(null, null) });
/** A write of Mira's, stamped on what Ben's book showed of the thing. */
const of = (edit: object, held: SheetRaw): object => ({ ...edit, on: writeBase(WHO, held) });
const held = (edit: object): SheetRaw => heldInBook({ character: null, notes: [], pins: [], slots: DEFAULT_BOOK_SLOTS }, edit as PlayerBookMessage);

/** Every kind of write a page makes ready of Ben's changes, by name, in their order. */
const EDITS: readonly (readonly [name: string, edit: object])[] = [
  ['note', own({ t: 'book-note', note: { id: NOTE_ID, title: 'The mill', body: 'Goblins under the wheel' } })],
  ['pin', own({ t: 'book-pin', pin: { id: PIN_ID, x: 0.5, y: 0.5, kind: 'danger', title: 'Mill', body: 'Goblins' } })],
  ['share', own({ t: 'book-share', kind: 'note', id: NOTE_ID, with: 'all' })],
  ['coins', of({ t: 'book-purse', purse: [{ name: 'Gold', amount: 25 }], from: [] }, null)],
  ['item', of({ t: 'book-item-add', id: ITEM_ID, count: 1, item: { name: 'Rope', type: null, price: null, description: null } }, null)],
  ['slot', of({ t: 'book-slots', slots: { hidden: [], own: [{ id: SLOT_ID, name: 'Belt' }] } }, held({ t: 'book-slots' }))],
  ['value', of({ t: 'book-field', key: 'speed', base: sheetBase('30 ft.'), value: '40 ft.' }, sheetBase('30 ft.'))],
  ['word', of({ t: 'book-list', op: 'add', key: 'tags', item: 'Sly' }, sheetBase(['Brave']))],
  ['ability', of({ t: 'book-ability', op: 'add', list: 'actions', after: CLEAVE, entry: { name: 'Roar', text: '', parts: {} } }, [CLEAVE])],
  ['resource', of({ t: 'book-resource', key: 'hp', current: 2 }, { current: 4, max: 12 })],
  ['gone item', of({ t: 'book-item-delete', id: GONE_ITEM }, null)],
  ['hidden value', of({ t: 'book-field', key: 'plot', base: sheetBase(PLOT), value: 'Nobody.' }, sheetBase(PLOT))],
];

/** The writes of `EDITS`, numbered from 1 in the list and on Ben's device. */
export const BEN_WRITES: readonly HandedWrite[] = EDITS.map(([, edit], at) => ({ seq: at + 1, edit: { ...edit, by: BEN_DEVICE, n: at + 1 } as HandedWrite['edit'] }));
/** The places of `BEN_WRITES` by name. */
export const BEN_SEQ: Readonly<Record<string, number>> = Object.fromEntries(EDITS.map(([name], at) => [name, at + 1]));
/** What becomes of each of `BEN_WRITES` at a table where nothing else happened: the item was never in the bag, the hidden value is not his to change. */
export const OUTCOMES: Readonly<Record<number, string>> = Object.fromEntries(BEN_WRITES.map(({ seq }) => [seq, seq === BEN_SEQ['gone item'] ? 'refused' : seq === BEN_SEQ['hidden value'] ? 'both' : 'taken']));

/** What the campaign's file and Mira's note hold of each of Ben's changes, counted: 1 is "there once". */
export function counted(disk: ReadonlyMap<string, StoredBook>, note: string, hp: number | undefined): Record<string, unknown> {
  const own = disk.get(ownBookOf(BEN));
  const mira = disk.get(MIRA_BOOK);
  const fields = propertiesOf(note) ?? {};
  const words = fields.tags as string[] | undefined;
  const actions = fields.actions as { name: string }[] | undefined;
  return {
    note: own?.notes.filter(({ id }) => id === NOTE_ID).length,
    shared: own?.notes.find(({ id }) => id === NOTE_ID)?.shared,
    pin: own?.pins.filter(({ id }) => id === PIN_ID).length,
    gold: mira?.purse.find(({ name }) => name === 'Gold')?.amount,
    rope: mira?.items.filter(({ name }) => name === 'Rope').length,
    belt: mira?.slots.own.filter(({ id }) => id === SLOT_ID).length,
    speed: fields.speed,
    plot: fields.plot,
    sly: words?.filter((word) => word === 'Sly').length,
    roar: actions?.filter(({ name }) => name === 'Roar').length,
    hp,
  };
}

/** Every change of Ben's there once, and nothing written over what he may not change. */
export const ALL_ONCE = { note: 1, shared: 'all', pin: 1, gold: 35, rope: 1, belt: 1, speed: '40 ft.', plot: PLOT, sly: 1, roar: 1, hp: 2 };
