import { describe, expect, it } from 'vitest';
import type { ReadingProfile } from '../../src/profiles/profileTypes';
import type { BoxedStatblock, BoxLearning, BoxPart } from '../../src/textReader/teach/boxes/boxTypes';
import { assign, matches } from './boxMatch';
import { act, type Session } from './boxUser';

/** The box teach harness's own rules on invented boxes: what counts as found, and how the user answers. */

const foot: BoxPart = { page: 3, rect: [40, 500, 290, 780] };
const split: BoxedStatblock = { parts: [foot, { page: 3, rect: [310, 40, 560, 120] }] };
const lone: BoxedStatblock = { parts: [{ page: 4, rect: [40, 40, 290, 400] }] };
const PROFILE = {} as ReadingProfile;

function learning(candidates: readonly BoxedStatblock[], next: BoxedStatblock | null): BoxLearning {
  return { profile: PROFILE, candidates: candidates.map((candidate) => ({ ...candidate, certainty: 0.5 })), next: next ? { ...next, certainty: 0.5 } : null, settled: false };
}

function session(): Session {
  return { boxes: [], answers: [], boxed: new Set() };
}

describe('box teach matching', () => {
  it('finds a split statblock only with its continuation', () => {
    expect(matches({ parts: [foot] }, split)).toBe(false);
    expect(matches({ parts: [{ page: 3, rect: [38, 498, 292, 784] }, { page: 3, rect: [308, 38, 562, 118] }] }, split)).toBe(true);
  });

  it('does not count how a statblock is cut into parts', () => {
    expect(matches({ parts: [{ page: 4, rect: [40, 40, 290, 200] }, { page: 4, rect: [40, 200, 290, 400] }] }, lone)).toBe(true);
  });

  it('pairs each truth with one candidate', () => {
    const found = assign([lone, { parts: [{ page: 4, rect: [41, 41, 289, 399] }] }, split], [lone, split]);
    expect([...found.entries()]).toEqual([[0, 0], [1, 2]]);
  });
});

describe('the user answering a suggestion', () => {
  it('says yes to a statblock found as boxed', () => {
    const user = session();
    expect(act('suggest', [lone, split], user, learning([lone, split], split), () => 0)).toBe('yes');
    expect(user.answers[0]?.verdict).toBe('yes');
  });

  it('adds the missing part to a split statblock found in half', () => {
    const half: BoxedStatblock = { parts: [foot] };
    const user = session();
    expect(act('suggest', [lone, split], user, learning([lone, half], half), () => 0)).toBe('adjust');
    const answer = user.answers[0];
    expect(answer?.verdict === 'adjust' ? answer.to.parts.length : 0).toBe(2);
    expect(answer?.verdict === 'adjust' && matches(answer.to, split)).toBe(true);
  });

  it('says no to a box that is no statblock', () => {
    const stray: BoxedStatblock = { parts: [{ page: 9, rect: [40, 40, 100, 60] }] };
    const user = session();
    expect(act('suggest', [lone, split], user, learning([lone, stray], stray), () => 0)).toBe('no');
  });

  it('boxes the first statblock nothing found when nothing is suggested', () => {
    const user = session();
    expect(act('suggest', [lone, split], user, learning([lone], null), () => 0)).toBe('box');
    expect(user.boxed).toEqual(new Set([1]));
    expect(matches(user.boxes[0] ?? lone, split)).toBe(true);
  });
});
