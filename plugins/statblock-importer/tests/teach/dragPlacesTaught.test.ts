import { describe, expect, it } from 'vitest';
import { templatesFrom } from '../../src/atlas/vaultTemplates';
import { boxesOf } from '../../src/scanJob/book/teachMerge';
import { NO_TEACHING, withFix } from '../../src/teach/bookTeaching';
import { readLayout } from '../../src/textReader/readLayout';
import { teachBook } from '../../src/textReader/teach/teachBook';
import { fixPattern } from '../../src/textReader/teach/fixes/fixPatterns';
import { boundTo } from '../../src/textReader/teach/fixes/fixRules';
import { TeachingBook } from '../../src/textReader/teach/teachingBook';
import type { BookLine } from '../../src/detect/detectTypes';
import type { LaidOutBook } from '../../src/textReader/readTextBook';
import { placeWords } from '../../src/textReader/teach/fixes/draggedWords';
import type { DraggedWord } from '../../src/textReader/teach/fixes/fixTypes';
import { lettersFrom } from '../../src/textReader/teach/fixes/lineLetters';
import { CASES, casePage, type DragCase } from './dragCases';
import { HAND_CASES, handCasePage } from './handCases';
import { sameValue } from './rule/ruleCheck';

/**
 * The reviews' pages taught as the worker teaches them: the drag sets its value on its own statblock, and what it
 * carries to the others, if anything, is what each prints where the words stand in the first, never the look-alike's.
 */

const TEMPLATES = templatesFrom([]).filter((template) => template.id === 'builtin:5e-2024-monster').map((template) => ({ json: template.raw }));

/** What a drag fixing `key` on the first of five statblocks carries to the others that is neither what they read before nor their truth, or is the look-alike's. */
function taught(lines: readonly BookLine[], laidOut: LaidOutBook, words: readonly DraggedWord[], spec: Pick<DragCase, 'name' | 'key' | 'value' | 'truth' | 'decoy' | 'place'>): { readonly wrong: unknown[]; readonly reach: string[]; readonly first: unknown } {
  const statblocks = readLayout(lines, [], TEMPLATES, {})?.statblocks ?? [];
  const [first] = statblocks;
  if (!first || statblocks.length !== 5) throw new Error(`${spec.name}: five statblocks were not read`);
  const teaching = withFix(NO_TEACHING, { statblock: boxesOf(first), key: spec.key, value: { kind: 'region', words } });
  const reply = teachBook(new TeachingBook(laidOut), teaching, [], TEMPLATES);
  const after = reply.read.statblocks.map((statblock) => statblock.fields[spec.key]);
  const wrong = statblocks.slice(1).flatMap((statblock, index) => {
    const [now, at] = [after[index + 1], index + 1];
    const fine = sameValue(now, statblock.fields[spec.key]) || sameValue(now, spec.truth(at));
    return fine && !sameValue(now, spec.decoy(at)) ? [] : [[statblock.fields.name, now]];
  });
  return { wrong, reach: reply.fixes.map((fix) => fix.reach), first: after[0] };
}

describe('a drag on the reviews\' pages, taught', () => {
  it.each(CASES.map((spec) => [spec.name, spec] as const))('%s', async (_name, spec) => {
    const { page, words } = await casePage(spec);
    const { wrong, reach, first } = taught(page.lines, page.laidOut, words, spec);
    expect([first, wrong]).toEqual([spec.value, []]);
    if ('none' in spec.place) expect(reach).toEqual(['statblock']);
  });

  it.each(HAND_CASES.map((spec) => [spec.name, spec] as const))('%s', async (_name, spec) => {
    const { lines, laidOut, words } = await handCasePage(spec);
    const place = placeWords({ lines, letters: lettersFrom(laidOut.glyphs) }, words);
    expect(typeof place === 'string' ? { none: place } : { from: place.head.text.slice(place.head.offset).split(' ')[0] }).toEqual(spec.place);
    const { wrong, reach, first } = taught(lines, laidOut, words, spec);
    expect([first, wrong]).toEqual([spec.value, []]);
    if ('none' in spec.place) expect(reach).toEqual(['statblock']);
    if (spec.carries) expect(reach).toEqual(['kind']);
  });

  it('binds a slot line\'s window around the dragged one of two alike values, and none where it cannot tell which was dragged', async () => {
    const spec = HAND_CASES.find((each) => each.name.includes('slot line with other text'));
    if (!spec) throw new Error('no such case');
    const book = new TeachingBook((await handCasePage(spec)).laidOut);
    const reading = book.reading(TEMPLATES);
    const variant = reading.mapping.variants[0];
    const readings = variant ? reading.reader.readingsOf(variant)?.readings ?? [] : [];
    const [own, ...others] = readings;
    const slot = own?.slots[0];
    const parts = variant ? reading.reader.templatePartsOf(variant.templateId) : undefined;
    if (!variant || !own || !slot || !parts) throw new Error('the first statblock reads no slot line');
    const bound = (at: number | null): unknown => boundTo(variant, { reading: own, piece: { kind: 'slot', slot }, key: 'initiative', value: 12, text: '12', beside: {}, siblings: others.map((each) => each.slots[0]?.text ?? ''), at }, parts)?.slots[0] ?? null;
    expect([slot.text, bound(18), bound(null)]).toEqual(['Tiny ooze 12, kin 12', expect.objectContaining({ field: 'initiative', cut: { before: ', kin ', after: '' } }), null]);
    // Made from the values, a pattern captures the first of two alike, whichever was shown.
    expect(fixPattern('12 / 12', 'initiative', 12, { ac: 12 }, ['3 / 7', '4 / 8', '5 / 9'], parts, 5)).toBeNull();
  });
});
