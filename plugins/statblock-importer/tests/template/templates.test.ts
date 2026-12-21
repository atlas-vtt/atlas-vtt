import { describe, expect, it } from 'vitest';
import { BX_CREATURE } from '../../src/atlasModel/statblocks/presets/bxCreature';
import { CAIRN_CREATURE } from '../../src/atlasModel/statblocks/presets/cairn';
import { D20_CREATURE } from '../../src/atlasModel/statblocks/presets/d20Creature';
import { FIVE_E_2014_MONSTER } from '../../src/atlasModel/statblocks/presets/fiveE2014';
import { GENERIC_CREATURE } from '../../src/atlasModel/statblocks/presets/generic';
import { FIVE_E_2024_MONSTER } from '../../src/atlasModel/statblocks/presets/fiveE2024';
import type { RecordReading } from '../../src/textReader/align/readingTypes';
import { templateParts } from '../../src/textReader/align/variantContext';
import { rankSample, rankTemplates, RANK_RECORDS } from '../../src/textReader/template/rankTemplates';
import { fitScore, templateFit, tightness } from '../../src/textReader/template/templateFit';
import type { VariantMapping } from '../../src/textReader/model/bookMapping';
import { labelVocabulary } from '../../src/textReader/align/labelVocabulary';
import { adversaryBook } from '../support/adversaryBook';
import { record } from '../support/jobFixtures';

/** A Cairn record as the reading gives it: "10 HP, 1 Armor, 12 STR, 13 DEX, 13 WIL, bite (d10)", then bullets. */
function cairnReading(id: string): RecordReading {
  const pair = (label: string, printed: string, value: string, ordinal: number): RecordReading['pairs'][number] => ({ label, printed, value, spans: [], ordinal, rare: false, beside: true });
  return {
    record: id, name: 'Basilisk', nameSpans: [], nameRest: '', slots: [], heads: [], columns: [],
    pairs: [pair('hp', 'HP', '10', 0), pair('armor', 'Armor', '1', 1), pair('str', 'STR', '12', 2), pair('dex', 'DEX', '13', 3), pair('wil', 'WIL', '13', 4), pair('_rest', '_rest', 'bite (d10)', 5)],
    cells: [{ label: 'str', numbers: [12], spans: [] }, { label: 'dex', numbers: [13], spans: [] }, { label: 'wil', numbers: [13], spans: [] }],
    entries: [{ head: null, name: 'Gaze', desc: 'A target facing the Basilisk is petrified.', nameLook: 'body', spans: [] }],
    free: [{ text: 'Long, serpentine lizards.', bullet: true, look: 'body', italic: false, spans: [] }],
  };
}

function cairnMapping(templateId: string, labels: VariantMapping['labels']): VariantMapping {
  return { id: 'v1', shape: 'block', templateId, start: 'name', labels, slots: [], entries: [{ head: null, field: 'abilities', source: 'rules' }], rareLabels: [], descriptionLook: null, entryLook: null, restField: 'attacks', freeText: null, besideLabels: true, skipped: false };
}

/** A record with labelled lines, a row of six scores and entries under a section head, as a book with run-in labels prints it. */
function headedReading(id: string, labels: readonly [string, string][], head: string): RecordReading {
  return {
    record: id, name: 'Marsh Hound', nameSpans: [], nameRest: '', slots: [], heads: [], columns: [], free: [],
    cells: ['str', 'dex', 'con', 'int', 'wis', 'cha'].map((label) => ({ label, numbers: [10], spans: [] })),
    pairs: labels.map(([label, printed], ordinal) => ({ label, printed, value: '12', spans: [], ordinal, rare: false, beside: true })),
    entries: [{ head, name: 'Bite', desc: 'One target.', nameLook: 'body', spans: [] }],
  };
}

function headedMapping(templateId: string, labels: readonly [string, string, string][], head: string, headField: string | null): VariantMapping {
  return {
    ...cairnMapping(templateId, labels.map(([label, printed, field]) => ({ label, printed, field, score: 1, reason: '', source: 'rules' as const }))),
    entries: [{ head, field: headField, source: 'rules' }], restField: null,
  };
}

describe('templates for a book', () => {
  it('ranks by what each template reads of the records, and says it as the book prints it', () => {
    const { book, detection, reader } = adversaryBook();
    const variant = detection.variants.find((entry) => entry.statblock);
    expect(variant).toBeDefined();
    if (!variant) return;
    const parts = [BX_CREATURE, CAIRN_CREATURE, FIVE_E_2024_MONSTER].map((entry) => templateParts(entry.template));
    const own = reader.templatePartsOf('test-adversary-a1b2c3');
    const ranks = rankTemplates({ lines: book.lines, detection, variant, records: reader.recordsOf(variant.id) }, own ? [...parts, own] : parts);
    expect(ranks[0]?.templateId).toBe('test-adversary-a1b2c3');
    expect(ranks[0]?.missing).toEqual([]);
    expect(ranks[0]?.matched).toEqual(expect.arrayContaining(['Difficulty', 'Thresholds', 'HP', 'Stress']));
    expect(ranks.at(-1)?.matched.length).toBeLessThan(ranks[0]?.matched.length ?? 0);
  });

  it('counts score slots the template has as read, so a Cairn stat line reads whole into the Cairn template', () => {
    const readings = [cairnReading('a'), cairnReading('b')];
    const vocabulary = labelVocabulary(readings);
    const cairn = templateParts(CAIRN_CREATURE.template);
    const rules = [{ label: 'hp', printed: 'HP', field: 'hp', score: 1, reason: '', source: 'rules' as const }, { label: 'armor', printed: 'Armor', field: 'armor', score: 1, reason: '', source: 'rules' as const }];
    const fit = templateFit(readings, vocabulary, cairnMapping(CAIRN_CREATURE.template.id, rules), cairn);
    expect(fit.items.filter((item) => item.named && !item.field)).toEqual([]);
    expect(fit.items.filter((item) => item.named).map((item) => item.printed).sort()).toEqual(['Armor', 'DEX', 'HP', 'STR', 'WIL']);
    const bx = templateParts(BX_CREATURE.template);
    const bxFit = templateFit(readings, vocabulary, cairnMapping(BX_CREATURE.template.id, rules), bx);
    expect(bxFit.items.filter((item) => item.named && !item.field).map((item) => item.printed).sort()).toEqual(['DEX', 'STR', 'WIL']);
    expect(fitScore(fit)).toBeGreaterThan(fitScore(bxFit));
  });

  it('ranks a template that gives every printed head a home above a smaller one that leaves a head out', () => {
    const readings = [headedReading('a', [['hp', 'HP']], 'actions'), headedReading('b', [['hp', 'HP']], 'actions')];
    const vocabulary = labelVocabulary(readings);
    const fiveE = templateFit(readings, vocabulary, headedMapping(FIVE_E_2014_MONSTER.template.id, [['hp', 'HP', 'hp']], 'actions', 'actions'), templateParts(FIVE_E_2014_MONSTER.template));
    const d20 = templateFit(readings, vocabulary, headedMapping(D20_CREATURE.template.id, [['hp', 'HP', 'hp']], 'actions', null), templateParts(D20_CREATURE.template));
    expect(d20.items.find((item) => item.key === 'actions')?.field).toBeNull();
    expect(tightness(d20)).toBeGreaterThan(tightness(fiveE));
    expect(fitScore(fiveE)).toBeGreaterThan(fitScore(d20));
  });

  it('counts a label the template names in the words the book prints above one it names by a synonym', () => {
    const labels: [string, string][] = [['armor class', 'Armor Class'], ['hit points', 'Hit Points']];
    const readings = [headedReading('a', labels, 'actions'), headedReading('b', labels, 'actions')];
    const vocabulary = labelVocabulary(readings);
    const rules: [string, string, string][] = [['armor class', 'Armor Class', 'ac'], ['hit points', 'Hit Points', 'hp']];
    const own = templateFit(readings, vocabulary, headedMapping(FIVE_E_2014_MONSTER.template.id, rules, 'actions', 'actions'), templateParts(FIVE_E_2014_MONSTER.template));
    const synonym = templateFit(readings, vocabulary, headedMapping(GENERIC_CREATURE.template.id, rules, 'actions', 'actions'), templateParts(GENERIC_CREATURE.template));
    expect(own.items.find((item) => item.key === 'armor class')?.quality).toBe(1);
    expect(synonym.items.find((item) => item.key === 'armor class')?.quality).toBeLessThan(1);
    expect(fitScore(own)).toBeGreaterThan(fitScore(synonym));
  });

  it('counts no list the records leave empty against a template, as a statblock may print no reactions', () => {
    const readings = [cairnReading('a'), cairnReading('b')];
    const parts = templateParts(FIVE_E_2024_MONSTER.template);
    const fit = templateFit(readings, labelVocabulary(readings), cairnMapping(FIVE_E_2024_MONSTER.template.id, []), parts);
    const lists = FIVE_E_2024_MONSTER.template.fields.filter((field) => field.type === 'entries' || field.type === 'spells').map((field) => field.key);
    expect(lists.length).toBeGreaterThan(0);
    expect(fit.unused).toEqual(expect.arrayContaining(['ac', 'hp']));
    expect(fit.unused.filter((key) => lists.includes(key))).toEqual([]);
  });

  it('tries each template on evenly spaced records, at most a fixed number', () => {
    const records = Array.from({ length: 200 }, (_, index) => record(index));
    const sample = rankSample(records);
    expect(sample).toHaveLength(RANK_RECORDS);
    expect(sample[0]?.id).toBe('p0:s0');
    expect(sample.at(-1)?.anchor.page).toBeGreaterThan(190);
    expect(rankSample(records.slice(0, 3))).toHaveLength(3);
  });
});
