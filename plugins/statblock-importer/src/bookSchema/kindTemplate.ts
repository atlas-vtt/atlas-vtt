import { blockIdSource, newTemplateId, type RandomSource } from '../atlasModel/statblocks/model/templateIds';
import { TEMPLATE_FORMAT, TEMPLATE_VERSION, type EntryShape, type FieldMeaning, type FieldValue, type StatblockTemplate, type TemplateBlock, type TemplateField } from '../atlasModel/statblocks/model/templateTypes';
import { headerRow, nameField, portraitField } from '../atlasModel/statblocks/presets/presetParts';
import { blockFor, fieldTypeOf } from '../scanJob/templateDraft';
import { tableProperty } from './placedUnits';
import { commonOrder } from './commonOrder';
import type { Home, PropertyPlan } from './propertyPlan';
import type { TokenRole } from './schemaTypes';
import type { ScoreTable } from './scoreTables';
import { cellKey, slotKeyOf, tableOver } from './writeStatblock';

/** The template of one kind of statblock: the labels the book prints, in its order, under its headings. */

/** A field all of whose values are numbers is one of numbers: "3 (Seen, Heard)" beside them makes it text, or the sheet calls it no number. */
function typeOf(values: readonly FieldValue[]): TemplateField['type'] {
  const type = fieldTypeOf(values);
  return type === 'number' && values.some((value) => typeof value === 'string' && value !== '') ? 'text' : type;
}

interface Made { readonly fields: readonly TemplateField[]; readonly blocks: readonly TemplateBlock[] }

/** What Atlas's tokens look for in a field, whatever it is called. */
const MEANINGS: Readonly<Partial<Record<TokenRole, FieldMeaning>>> = { 'hit-points': 'hit-points', armour: 'armor', initiative: 'initiative' };

const meaningOf = (role: TokenRole | null): Pick<TemplateField, 'meaning'> => {
  const meaning = role ? MEANINGS[role] : undefined;
  return meaning ? { meaning } : {};
};

/** The columns of a printed table of entries ("Weapon  %  Damage"), as the parts each entry shows before its text. */
function entryShape(home: Home & { kind: 'slot' }): EntryShape | undefined {
  const table = tableOver(home);
  const lines = home.units.flatMap((unit) => unit.items).filter((item) => table !== null && item.table === table).map((item) => item.parts.map((part) => part.label ?? ''));
  // As most lines print them, whichever statblock has a column the others lack.
  const names = new Map(commonOrder(lines).map((label) => [cellKey(label), label]));
  const extras = [...names].map(([key, label]) => ({ key, label, type: 'text' as const }));
  return extras.length > 0 ? { extras } : undefined;
}

export function kindTemplate(name: string, values: readonly Readonly<Record<string, FieldValue>>[], plan: PropertyPlan, keys: ReadonlyMap<string, string>, random: RandomSource): StatblockTemplate {
  const nextId = blockIdSource([], random);
  const keyFor = (property: string): string => keys.get(property) ?? 'field';

  const scoresOf = (table: ScoreTable): Made => {
    const labels = table.slots.map((slot) => slot.label.replace(/[.:]$/, ''));
    const field: TemplateField = { key: keyFor(tableProperty(table)), label: '', type: 'scores', slots: labels, slotKeys: table.slots.map((_, slot) => slotKeyOf(table, slot)) };
    const beside = Array.from({ length: table.columns - 1 }, (_, at) => ({ key: keyFor(tableProperty(table, at + 1)), signed: table.signed[at + 1] === true }));
    return {
      fields: [field, ...beside.map(({ key }): TemplateField => ({ key, label: '', type: 'pairs' }))],
      blocks: [{
        id: nextId(), type: 'scores', field: field.key, ...(table.signed[0] ? { display: 'signed' as const } : {}),
        ...(beside.length > 0 ? { orientation: 'table' as const, perLine: 3, columns: beside.map(({ key, signed }) => ({ label: '', field: key, display: signed ? 'signed' as const : 'plain' as const })) } : { orientation: 'row' as const }),
      }],
    };
  };

  /** What stands in few of them shows only there, not as an empty line to fill in all the others. */
  const ifHeld = (key: string, holds: boolean): Pick<TemplateBlock, 'showWhen'> => (holds ? { showWhen: { field: key, is: 'present' } } : {});

  const slotOf = (home: Home & { kind: 'slot' }): Made => {
    const [key, shape] = [keyFor(home.id), entryShape(home)];
    const over = { ...(home.heading ? { heading: home.heading } : {}), ...ifHeld(key, home.scarce || !home.heading) };
    if (home.plain) return { fields: [{ key, label: home.heading, type: fieldTypeOf(values.flatMap((each) => each[key] ?? [])) }], blocks: [{ id: nextId(), type: 'text', field: key, ...over }] };
    return { fields: [{ key, label: home.heading, type: 'entries', ...(shape ? { entry: shape } : {}) }], blocks: [{ id: nextId(), type: 'entries', field: key, ...over }] };
  };

  const madeOf = (home: Home): Made => {
    if (home.kind === 'heading') return { fields: [], blocks: [{ id: nextId(), type: 'heading', text: home.text, level: 'minor', ...(home.when === null ? {} : { showWhen: { field: keyFor(home.when), is: 'present' as const } }) }] };
    if (home.kind === 'scores') return scoresOf(home.table);
    if (home.kind === 'slot') return slotOf(home);
    if (home.kind === 'listed') return { fields: [{ key: keyFor(home.id), label: home.label, type: 'number', ...meaningOf(home.role) }], blocks: [] };
    const { label } = home;
    const key = keyFor(home.id);
    const field: TemplateField = { key, label, type: home.pairs ? 'pairs' : (home.role === null ? typeOf : fieldTypeOf)(values.flatMap((each) => each[key] ?? [])), ...meaningOf(home.role) };
    const id = nextId();
    if (home.pairs) return { fields: [field], blocks: [{ id, type: 'pairs', field: key, label, display: home.pairs.signed ? 'signed' : 'plain', ...ifHeld(key, home.scarce) }] };
    // A line the book gives no label shows as the line it is.
    return { fields: [field], blocks: [{ ...(label ? blockFor(field, id) : { id, type: 'text', field: key }), ...ifHeld(key, home.scarce || !label) }] };
  };

  const header = headerRow({ row: nextId(), section: nextId(), image: nextId() }, [{ id: nextId(), type: 'title', field: 'name', level: 1 }]);
  const divider: TemplateBlock = { id: nextId(), type: 'divider' };
  const made = plan.homes.map(madeOf);
  return {
    format: TEMPLATE_FORMAT, version: TEMPLATE_VERSION, id: newTemplateId(name, random),
    fields: [nameField(), portraitField(), ...made.flatMap((each) => each.fields)],
    layout: { maxColumns: 2, blocks: [header, divider, ...made.flatMap((each) => each.blocks)] },
  };
}
