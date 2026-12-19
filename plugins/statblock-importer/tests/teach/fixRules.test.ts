import { describe, expect, it } from 'vitest';
import type { SpanId } from '../../src/pipeline/analysisTypes';
import { TEMPLATE_FORMAT, TEMPLATE_VERSION, type FieldValue, type StatblockTemplate } from '../../src/atlasModel/statblocks/model/templateTypes';
import type { LabelPair, RecordReading, SlotLine } from '../../src/textReader/align/readingTypes';
import { templateParts } from '../../src/textReader/align/variantContext';
import type { VariantMapping } from '../../src/textReader/model/bookMapping';
import { pieceAt } from '../../src/textReader/teach/fixes/fixPieces';
import { filledBy } from '../../src/textReader/model/ruleFields';
import { boundTo, unbound, type FixSpot } from '../../src/textReader/teach/fixes/fixRules';
import { adversaryBook } from '../support/adversaryBook';

const template: StatblockTemplate = {
  format: TEMPLATE_FORMAT,
  version: TEMPLATE_VERSION,
  id: 'test-fix-rules-q4w8e2',
  fields: [
    { key: 'name', label: 'Name', type: 'text' },
    { key: 'armour', label: 'Armour', type: 'text' },
    { key: 'hp', label: 'Hit Points', type: 'number' },
    { key: 'kind', label: 'Kind', type: 'text' },
    { key: 'moves', label: 'Moves', type: 'entries' },
  ],
  layout: { maxColumns: 1, blocks: [{ id: 'title000', type: 'title', field: 'name', level: 1 }] },
};
const parts = templateParts(template);

const pair = (label: string, value: string, span: SpanId): LabelPair => ({ label, printed: label, value, spans: [span], ordinal: 0, rare: false, beside: false });
const slot = (text: string, span: SpanId): SlotLine => ({ look: 'Serif|9|000000', nth: 0, place: 0, text, italic: false, spans: [span], endHyphen: null });

/** An invented record: a kind line, a guard label read into the hit points by the rules, an armour label read into nothing, and moves under a head. */
const reading: RecordReading = {
  record: 'r1', name: 'Fen Wisp', nameSpans: ['p0:s0'], nameRest: '',
  slots: [slot('Small marsh spirit', 'p0:s1')],
  pairs: [pair('guard', '9', 'p0:s2'), pair('shell', 'woven reeds', 'p0:s3'), pair('vigour', '14', 'p0:s4')],
  entries: [{ head: 'moves', name: 'Flicker', desc: 'It blinks away.', nameLook: 'Serif-Bold|9|000000', spans: ['p0:s5'] }],
  free: [], heads: ['moves'], cells: [], columns: [],
};

const variant: VariantMapping = {
  id: 'v1', shape: 'block', templateId: template.id, start: 'Display|14|000000',
  labels: [
    { label: 'guard', printed: 'Guard', field: 'hp', score: 0.6, reason: 'derived', source: 'rules' },
    { label: 'shell', printed: 'Shell', field: null, score: 0, reason: 'no field', source: 'rules' },
    { label: 'vigour', printed: 'Vigour', field: null, score: 0, reason: 'no field', source: 'rules' },
  ],
  slots: [], entries: [{ head: 'moves', field: null, source: 'rules' }], rareLabels: [],
  descriptionLook: null, entryLook: null, restField: null, freeText: null, besideLabels: false, skipped: false,
};

function piece(spans: readonly SpanId[], text: string): NonNullable<ReturnType<typeof pieceAt>> {
  const found = pieceAt(reading, spans, text);
  if (!found) throw new Error(`no piece holds ${spans.join(', ')}`);
  return found;
}

function spot(spans: readonly SpanId[], key: string, value: FieldValue, text: string, siblings: readonly string[] = []): FixSpot {
  return { reading, piece: piece(spans, text), key, value, text, beside: {}, siblings, at: null };
}

describe('a kind\'s rules after one fix', () => {
  it('binds the label before a value shown to the field, and stops another label of the record filling that field', () => {
    const next = boundTo(variant, spot(['p0:s4'], 'hp', 14, '14'), parts);
    expect(next?.labels.find((rule) => rule.label === 'vigour')).toMatchObject({ field: 'hp', source: 'fix' });
    expect(next?.labels.find((rule) => rule.label === 'guard')).toMatchObject({ field: null, source: 'fix' });
  });

  it('binds a label whose whole text is the value, a slot line by its look and place, and entries by their head', () => {
    expect(boundTo(variant, spot(['p0:s3'], 'armour', 'woven reeds', 'woven reeds'), parts)?.labels.find((rule) => rule.label === 'shell')).toMatchObject({ field: 'armour' });
    expect(boundTo(variant, spot(['p0:s1'], 'kind', 'Small marsh spirit', 'Small marsh spirit'), parts)?.slots).toEqual([{ look: 'Serif|9|000000', nth: 0, field: 'kind', shape: expect.any(String) as string, source: 'fix' }]);
    expect(boundTo(variant, spot(['p0:s5'], 'moves', [{ name: 'Flicker', desc: 'It blinks away.' }], 'Flicker. It blinks away.'), parts)?.entries).toEqual([{ head: 'moves', field: 'moves', source: 'fix' }]);
  });

  it('reads part of a piece through a pattern where the text around it is set alike in the kind\'s other statblocks, through a window where only its edges are, and makes no rule where nothing around it recurs', () => {
    const vigour: RecordReading = { ...reading, pairs: [pair('vigour', '14 (rested)', 'p0:s4')] };
    const inside = { reading: vigour, piece: { kind: 'pair', pair: pair('vigour', '14 (rested)', 'p0:s4') }, key: 'hp', value: 14, text: '14', beside: {}, at: null } as const;
    expect(boundTo(variant, { ...inside, siblings: ['9 (rested)', '22 (rested)'] }, parts)?.labels.find((rule) => rule.label === 'vigour')).toMatchObject({ field: 'hp', reader: '{hp} (rested)' });
    expect(boundTo(variant, { ...inside, siblings: ['9 (worn)', '22 (hurt)'] }, parts)?.labels.find((rule) => rule.label === 'vigour')).toMatchObject({ field: 'hp', cut: { before: '', after: '(' } });
    expect(boundTo(variant, spot(['p0:s1'], 'kind', 'marsh', 'marsh', ['Large marsh spirit']), parts)).toBeNull();
  });

  it('unbinds the label a wrong value was read from, and leaves the rules alone where none read it', () => {
    expect(unbound(variant, piece(['p0:s2'], '9'), 'hp')?.labels.find((rule) => rule.label === 'guard')).toMatchObject({ field: null, source: 'fix' });
    expect(unbound(variant, piece(['p0:s3'], 'woven reeds'), 'armour')).toBeNull();
  });

  it('takes the piece whose text is the one selected where several share a span', () => {
    const shared: RecordReading = { ...reading, pairs: [pair('guard', '9', 'p0:s9'), pair('vigour', '14', 'p0:s9')] };
    expect(pieceAt(shared, ['p0:s9'], '14')).toMatchObject({ kind: 'pair', pair: { label: 'vigour' } });
    expect(pieceAt(shared, ['p0:s9'], '9')).toMatchObject({ kind: 'pair', pair: { label: 'guard' } });
  });

  it('names the fields a rule fills exactly: a pattern capturing a longer key does not fill the shorter one', () => {
    expect([...filledBy({ label: 'guard', printed: 'Guard', field: 'hp', score: 1, reason: '', source: 'fix', reader: '{hp_formula} [({armour|upper})]' })].sort()).toEqual(['armour', 'hp', 'hp_formula']);
    const formula: VariantMapping = { ...variant, labels: [{ label: 'guard', printed: 'Guard', field: 'kind', score: 1, reason: '', source: 'rules', reader: '{hp_formula}' }] };
    expect(unbound(formula, piece(['p0:s2'], '9'), 'hp')).toBeNull();
  });

  it('stops a pattern reading several fields from filling the one emptied, and keeps it reading the others', () => {
    const both: VariantMapping = { ...variant, labels: [{ label: 'guard', printed: 'Guard', field: 'hp', score: 1, reason: '', source: 'rules', reader: '{hp} ({armour})' }] };
    const next = unbound(both, piece(['p0:s2'], '9'), 'armour')?.labels.find((rule) => rule.label === 'guard');
    if (!next) throw new Error('the label lost its rule');
    expect(next).toMatchObject({ field: 'hp', reader: '{hp} ({armour})', drop: ['armour'] });
    expect([...filledBy(next)]).toEqual(['hp']);
  });

});

describe('a fix on the text after the stat lines', () => {
  it('binds it to the field only where most of the kind\'s other statblocks print text there as long and with as many sentences', () => {
    const free = { text: 'Claws and a bite', bullet: false, look: 'Serif|9|000000', italic: false, spans: ['p0:s6' as const] };
    const spot = { reading: { ...reading, free: [free] }, piece: { kind: 'free', free }, key: 'kind', value: 'Claws and a bite', text: 'Claws and a bite', beside: {}, at: null } as const;
    const prose = 'It drifts over the marsh at dusk. Travellers who follow its pale light into the reeds are never seen again.';
    expect(boundTo(variant, { ...spot, siblings: [prose, prose, 'Horns and hooves'] }, parts)).toBeNull();
    expect(boundTo(variant, { ...spot, siblings: ['Horns and hooves', 'A sting and claws', prose] }, parts)?.freeText).toEqual({ field: 'kind', bullet: false, source: 'fix' });
  });
});

describe('a fix that narrows a text its label fills whole', () => {
  it('teaches no window that would cut off what the kind\'s other statblocks print after it, but narrows a number', () => {
    const shell: RecordReading = { ...reading, pairs: [pair('shell', 'woven reeds and moss', 'p0:s3')] };
    const whole: VariantMapping = { ...variant, labels: [{ label: 'shell', printed: 'Shell', field: 'armour', score: 1, reason: '', source: 'rules' }] };
    const narrowed = { reading: shell, piece: { kind: 'pair', pair: pair('shell', 'woven reeds and moss', 'p0:s3') }, key: 'armour', value: 'woven reeds', text: 'woven reeds', beside: {}, at: null, siblings: ['oak bark and lichen', 'pine needles and ferns', 'reeds and dry grass'] } as const;
    expect(boundTo(whole, narrowed, parts)).toBeNull();
    expect(boundTo(whole, { ...narrowed, siblings: ['oak bark and', 'pine needles and', 'reeds and'] }, parts)?.labels.find((rule) => rule.label === 'shell')).toMatchObject({ field: 'armour', cut: { before: '', after: 'and' } });
    const vigour: RecordReading = { ...reading, pairs: [pair('vigour', '14 (rested)', 'p0:s4')] };
    const counted: VariantMapping = { ...variant, labels: [{ label: 'vigour', printed: 'Vigour', field: 'hp', score: 1, reason: '', source: 'rules' }] };
    const number = { reading: vigour, piece: { kind: 'pair', pair: pair('vigour', '14 (rested)', 'p0:s4') }, key: 'hp', value: 14, text: '14', beside: {}, at: null, siblings: ['9 (worn)', '22 (hurt)'] } as const;
    expect(boundTo(counted, number, parts)?.labels.find((rule) => rule.label === 'vigour')).toMatchObject({ field: 'hp', cut: { before: '', after: '(' } });
  });
});

describe('a line read by a pattern of several fields, one of them emptied', () => {
  it('keeps the other fields the line gives', () => {
    const { reader, templateId } = adversaryBook();
    const mapping = reader.derive(() => templateId);
    const [kind] = mapping.variants;
    const line = kind ? reader.readingsOf(kind)?.readings[0]?.slots[0] : undefined;
    if (!kind || !line) throw new Error('no tier line');
    const next = unbound(kind, { kind: 'slot', slot: line }, 'type');
    const [first] = reader.apply({ variants: next ? [next] : [] });
    expect([first?.fields.tier?.value, first?.fields.type?.value]).toEqual([1, undefined]);
  });
});
