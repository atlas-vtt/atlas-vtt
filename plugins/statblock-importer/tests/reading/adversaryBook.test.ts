import { describe, expect, it } from 'vitest';
import { detectRecords } from '../../src/detect/detectRecords';
import type { LineSpan } from '../../src/detect/detectTypes';
import { BookReader } from '../../src/textReader/bookReader';
import { adversaryBook } from '../support/adversaryBook';
import { adversaryTemplate } from '../support/templates';
import { ADVERSARIES } from '../support/templates';

/** The whole reading on an invented two-page-per-chapter bestiary: detection, rules, filling. */

describe('reading an invented bestiary', () => {
  const { detection, reader, templateId } = adversaryBook();

  it('detects every adversary by its name style and nothing else', () => {
    expect(detection.records.map((record) => record.name)).toEqual(ADVERSARIES.map((entry) => entry.name));
    expect(detection.variants.filter((variant) => variant.statblock)).toHaveLength(1);
    expect(detection.records[0]?.detection.reasons.length).toBeGreaterThan(0);
  });

  it('aligns the book labels with the template fields and leaves the weapon name to the pattern', () => {
    const mapping = reader.derive(() => templateId);
    const variant = mapping.variants[0];
    const fields = Object.fromEntries((variant?.labels ?? []).map((rule) => [rule.label, rule.field]));
    expect(fields).toMatchObject({ difficulty: 'difficulty', thresholds: 'thresholds', hp: 'hp', stress: 'stress', atk: 'atk', 'motives tactics': 'motives_and_tactics' });
    expect(variant?.slots[0]?.reader).toBe('Tier {tier} {type}');
    expect(variant?.rareLabels[0]?.reader).toContain('{attack}');
  });

  it('fills every field from the book and marks the values two readings agree on', () => {
    const mapping = reader.derive(() => templateId);
    const results = reader.apply(mapping);
    const first = results[0];
    expect(first?.fields.tier?.value).toBe(1);
    expect(first?.fields.type?.value).toBe('Skulk');
    expect(first?.fields.description?.value).toBe('A skulk made up for this test.');
    expect(first?.fields.hp?.value).toBe(4);
    expect(first?.fields.attack?.value).toBe('Claws');
    expect(first?.fields.damage?.value).toBe('1d8+1 phy');
    expect(first?.fields.feats?.value).toEqual([
      { name: 'Cling - Passive', desc: 'It climbs walls as easily as it walks.' },
      { name: 'Pounce - Action', desc: 'Mark a Stress to leap on a target.' },
    ]);
    expect(first?.fields.hp?.status).toBe('ok');
    expect(first?.fields.hp?.sources.length).toBeGreaterThan(0);
    expect(results.every((result) => result.bucket === 'ready')).toBe(true);
  });

  it('says why in plain sentences, without words the importer never uses', () => {
    const results = reader.apply(reader.derive(() => templateId));
    const sentences = results.flatMap((result) => Object.values(result.fields).flatMap((field) => field.factors.map((factor) => factor.sentence)));
    expect(sentences.length).toBeGreaterThan(0);
    for (const sentence of sentences) expect(sentence).not.toMatch(/\b(learn|train|AI|smart|intelligent|magic)\w*/i);
  });

  it('takes a description the book set in another face of the same style, and flags it', () => {
    const { book } = adversaryBook();
    const lede = book.lines.find((line) => line.text.includes('made up for this test') && line.page === 1)?.spans[0] as { -readonly [K in keyof LineSpan]: LineSpan[K] } | undefined;
    expect(lede).toBeDefined();
    if (!lede) return;
    lede.face = 'Slab-LightItalic';
    lede.look = lede.look.replace(/^[^|]+/, 'Slab-LightItalic');
    const again = new BookReader(book.lines, detectRecords(book.lines));
    const template = adversaryTemplate();
    again.setTemplate(template);
    const results = again.apply(again.derive(() => template.id));
    const odd = results.find((result) => result.fields.description?.status !== 'ok');
    expect(results.every((result) => String(result.fields.description?.value ?? '').endsWith('made up for this test.'))).toBe(true);
    expect(odd?.fields.description?.status).toBe('check');
  });
});
