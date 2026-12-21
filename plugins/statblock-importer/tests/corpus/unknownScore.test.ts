import { describe, expect, it } from 'vitest';
import type { Rect } from '../../src/geometry/rect';
import type { ReadStatblock } from '../../src/scanJob/scanJobTypes';
import { carriedWrong, emptyKeys, fieldShare, fixShare, scoreRead } from './unknownScore';
import { onCovered, type UnknownBook, type UnknownStatblock } from './unknownTruth';

/** The unknown-book scoring on an invented truth: what a truth of sampled pages judges, and what it leaves alone. */

const HERE: Rect = [40, 100, 290, 300];
const statblock: UnknownStatblock = { id: 's01', names: ['Gnaw'], parts: [{ page: 3, rect: HERE }], extras: [], optional: null, fields: { hp: 6 }, anyOf: {}, unscored: false };

function book(covered: readonly number[] | null): UnknownBook {
  return { hash: 'test', pdf: '', template: 'builtin:bx-creature', system: null, covered: covered && new Set(covered), unscoredKeys: new Set(), statblocks: [statblock] };
}

function frame(page: number, rect: Rect, further: ReadStatblock['furtherParts'] = undefined): ReadStatblock {
  return { id: `p${page}`, page, rect, ...(further ? { furtherParts: further } : {}), fields: { name: 'Gnaw', hp: 6 }, doubts: [] };
}

describe('unknown-book scoring under a truth of sampled pages', () => {
  it('neither finds nor charges a frame wholly off the covered pages', () => {
    const score = scoreRead([frame(3, HERE), frame(5, HERE)], book([3]), 4);
    expect([score.found, score.right, score.frames, score.junk, score.junkFields]).toEqual([1, 2, 1, 0, 0]);
  });

  it('charges the same frame as junk where the truth covers the whole book', () => {
    const score = scoreRead([frame(3, HERE), frame(5, HERE)], book(null), 4);
    expect([score.found, score.frames, score.junk, score.junkFields]).toEqual([1, 2, 1, 4]);
  });

  it('does not let an off-page frame find a statblock', () => {
    const score = scoreRead([frame(5, HERE)], book([3]), 4);
    expect([score.found, score.junk, score.failures.missed]).toEqual([0, 0, 1]);
  });

  it('judges a frame that touches a covered page as before', () => {
    const elsewhere = scoreRead([frame(3, [300, 400, 500, 600])], book([3]), 4);
    expect([elsewhere.found, elsewhere.junk]).toEqual([0, 1]);
    const spanning = scoreRead([frame(5, HERE, [{ page: 3, rect: HERE }])], book([3]), 4);
    expect([spanning.frames, spanning.found, spanning.failures['stray-part']]).toEqual([1, 1, 1]);
  });

  it('knows which boxes a truth can judge', () => {
    expect(onCovered(book([3]), [{ page: 5, rect: HERE }])).toBe(false);
    expect(onCovered(book([3]), [{ page: 5, rect: HERE }, { page: 3, rect: HERE }])).toBe(true);
    expect(onCovered(book(null), [{ page: 5, rect: HERE }])).toBe(true);
  });
});

describe('values read where the truth holds none', () => {
  const at = (page: number, fields: Record<string, unknown>, unscored = false): UnknownStatblock => ({ id: `s${page}`, names: [`Gnaw ${page}`], parts: [{ page, rect: HERE }], extras: [], optional: null, fields, anyOf: {}, unscored });
  const truths = [at(1, { hp: 6, morale: 7, traits: 'Bites' }), at(2, { hp: 5, morale: 8 }), at(3, { hp: 4 }), at(4, { hp: 3 }, true)];
  const kept: UnknownBook = { hash: 'test', pdf: '', template: 'builtin:bx-creature', system: null, covered: null, unscoredKeys: new Set(), statblocks: truths };
  const read = (page: number, fields: Record<string, unknown>): ReadStatblock => ({ id: `p${page}`, page, rect: HERE, fields: { name: `Gnaw ${page}`, ...fields } as ReadStatblock['fields'], doubts: [] });

  it('holds empty a key another of the book\'s statblocks holds, but none on a statblock whose notes left something unscored', () => {
    const empties = emptyKeys(kept);
    expect([...(empties.get('s3') ?? [])]).toEqual(['morale', 'traits']);
    expect([...(empties.get('s2') ?? [])]).toEqual(['traits']);
    expect([...(empties.get('s1') ?? [])]).toEqual([]);
    expect([...(empties.get('s4') ?? [])]).toEqual([]);
  });

  it('holds empty no key the book-level notes leave unscored', () => {
    const empties = emptyKeys({ ...kept, unscoredKeys: new Set(['traits']) });
    expect([...(empties.get('s3') ?? [])]).toEqual(['morale']);
    expect([...(empties.get('s2') ?? [])]).toEqual([]);
  });

  it('counts the wrong values a fix brought: changed since the first fix and unlike the truth, on found statblocks only', () => {
    const before = [read(1, { hp: 6, morale: 2 }), read(2, { hp: 9 }), read(3, {})];
    const after = [read(1, { hp: 6, morale: 3 }), read(2, { hp: 9, morale: 8 }), read(3, { hp: 7, traits: 'Bites' })];
    const carried = carriedWrong(after, before, kept);
    expect(carried.count).toBe(2);
    expect(carried.notes.map((note) => note.split(':')[0])).toEqual(['s1 Gnaw 1 morale', 's3 Gnaw 3 hp']);
    expect(carriedWrong(before, before, kept).count).toBe(0);
  });

  it('charges each value read into an empty field in the fix share alone', () => {
    const score = scoreRead([read(1, { hp: 6, morale: 7 }), read(2, { hp: 5, morale: 8, traits: [] }), read(3, { hp: 4, morale: 8, traits: 'Bites' }), read(4, { hp: 3, morale: 2 })], kept, 12);
    expect([score.right, score.fields, score.overfilled]).toEqual([10, 11, 2]);
    expect(fieldShare(score)).toBeCloseTo(10 / 11);
    expect(fixShare(score)).toBeCloseTo(10 / 13);
  });
});
