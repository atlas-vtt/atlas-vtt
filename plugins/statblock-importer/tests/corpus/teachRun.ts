import type { BookLine } from '../../src/detect/detectTypes';
import { NEARLY_ALWAYS } from '../../src/rules/thresholds';
import type { RecordResult } from '../../src/textReader/fill/fillTypes';
import type { BookMapping } from '../../src/textReader/model/bookMapping';
import type { RulesReading } from '../../src/textReader/readLayout';
import { ruleFromExample } from '../../src/textReader/teach/ruleFromExample';
import type { Matched } from './matchGolden';
import { sameValue } from './sameValue';
import type { TemplateFields } from './scoreFields';
import { scoreRest, type Misses, type TeachScore } from './teachScore';
import { actionsOf, correct, recordText, withWrongPick, type Correction } from './teachUser';

/**
 * Teaching one Book with its profile hidden, as the teach flow would: read by the rules alone into
 * the templates the user keeps (`choice`; a kind the ranking read into another costs one action),
 * the first statblock of each kind corrected and taught, then a second and a third chosen in three
 * orders: by doubt (where the rules alone and the taught reading disagree, then the value doubts,
 * then the usual fields missing), in book order, and at random with a fixed seed. Only statblocks
 * the truth holds can be examples, as only those can be corrected here.
 */

export type Order = 'doubt' | 'book' | 'random';
export const ORDERS: readonly Order[] = ['doubt', 'book', 'random'];
export const EXAMPLES = 3;

type Pair = Matched['pairs'][number];

export interface NoiseRun {
  readonly kinds: number;
  readonly clean: TeachScore;
  readonly noisy: TeachScore;
  /** After a right second example in doubt order. */
  readonly noisyThenRight: TeachScore;
  /** Kinds where the wrong pick changed what the rest read. */
  readonly harmful: number;
  /** Of those: the example no longer reads as confirmed at once, after the next example, or the changed values carry a doubt. */
  readonly brokenAtOnce: number;
  readonly brokenNext: number;
  readonly doubted: number;
}

export interface BookRun {
  readonly kinds: number;
  readonly rules: TeachScore;
  /** Per order, the score after one, two and three examples per kind. */
  readonly steps: Readonly<Record<Order, readonly TeachScore[]>>;
  /** Per order and number of examples: the actions each kind took so far. */
  readonly actions: Readonly<Record<Order, readonly (readonly number[])[]>>;
  /** Kinds whose first example reads back as confirmed once taught. */
  readonly readBack: number;
  readonly misses: Misses;
  readonly noise: NoiseRun;
}

export interface TeachBook {
  readonly lines: readonly BookLine[];
  readonly reading: RulesReading;
  readonly matched: Matched;
  /** The template the user keeps for each kind. */
  readonly choice: ReadonlyMap<string, string>;
  readonly seed: string;
}

/** A small seeded generator (mulberry32), so the random order is the same on every run. */
function random(seed: string): () => number {
  let state = [...seed].reduce((hash, char) => Math.imul(hash ^ char.charCodeAt(0), 16777619), 2166136261) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function byRecord(results: readonly RecordResult[]): Map<string, RecordResult> {
  return new Map(results.map((result) => [result.record, result]));
}

export function teachRun(book: TeachBook): BookRun {
  const { lines, reading, matched, choice } = book;
  const { reader } = reading;
  const fieldsOf = (variant: string): TemplateFields | undefined => {
    const id = choice.get(variant);
    return id ? reader.templatePartsOf(id)?.model.fields : undefined;
  };
  const at = new Map(reader.detection.records.map((record, index) => [record.id, index]));
  const kinds = new Map<string, Pair[]>();
  for (const pair of [...matched.pairs].sort((a, b) => (at.get(a.record.id) ?? 0) - (at.get(b.record.id) ?? 0))) {
    if (!choice.has(pair.record.variant)) continue;
    kinds.set(pair.record.variant, [...(kinds.get(pair.record.variant) ?? []), pair]);
  }
  const base = reader.derive((variant) => choice.get(variant) ?? null);
  const rulesResults = reader.apply(base);
  const rulesBy = byRecord(rulesResults);

  interface Taught { readonly mapping: BookMapping; readonly corrections: Map<string, Correction>; readonly wrong: Map<string, { key: string; wrong: unknown }> }
  const teach = (mapping: BookMapping, results: readonly RecordResult[], picks: ReadonlyMap<string, Pair>, wrongPick = false): Taught => {
    const current = byRecord(results);
    const corrections = new Map<string, Correction>();
    const wrong = new Map<string, { key: string; wrong: unknown }>();
    let next = mapping;
    for (const [variant, pair] of picks) {
      const kind = next.variants.find((entry) => entry.id === variant);
      const parts = kind ? reader.templatePartsOf(kind.templateId) : undefined;
      const recordReading = kind ? reader.readingsOf(kind)?.readings.find((entry) => entry.record === pair.record.id) : undefined;
      const result = current.get(pair.record.id);
      const fields = fieldsOf(variant);
      if (!kind || !parts || !recordReading || !result || !fields) continue;
      const text = recordText(lines, pair.record);
      let correction = correct(pair.golden, result, fields, text);
      const noisy = wrongPick ? withWrongPick(correction, pair.golden, text) : null;
      if (noisy) {
        correction = noisy.correction;
        wrong.set(variant, { key: noisy.key, wrong: noisy.wrong });
      }
      corrections.set(variant, correction);
      const taught = ruleFromExample(kind, { reading: recordReading, values: correction.taught }, parts);
      next = { variants: next.variants.map((entry) => (entry.id === variant ? taught : entry)) };
    }
    return { mapping: next, corrections, wrong };
  };

  const doubtRank = (result: RecordResult | undefined, usual: ReadonlySet<string>): [number, number] => {
    if (!result) return [-1, -1];
    const rules = rulesBy.get(result.record);
    const keys = new Set([...Object.keys(result.fields), ...Object.keys(rules?.fields ?? {})]);
    const disagree = [...keys].filter((key) => JSON.stringify(result.fields[key]?.value) !== JSON.stringify(rules?.fields[key]?.value)).length;
    const doubts = Object.values(result.fields).filter((field) => field.status === 'check' || field.status === 'misfit').length + result.unmappedText.length;
    return [disagree + doubts, [...usual].filter((key) => result.fields[key]?.value === undefined).length];
  };

  const nextPicks = (order: Order, results: readonly RecordResult[], examples: ReadonlyMap<string, ReadonlySet<string>>, step: number): Map<string, Pair> => {
    const current = byRecord(results);
    const picks = new Map<string, Pair>();
    for (const [variant, pairs] of kinds) {
      const left = pairs.filter((pair) => !examples.get(variant)?.has(pair.record.id));
      if (!left.length) continue;
      if (order === 'book') picks.set(variant, left[0] as Pair);
      else if (order === 'random') picks.set(variant, left[Math.floor(random(`${book.seed}:${variant}:${step}`)() * left.length)] as Pair);
      else {
        const all = results.filter((result) => result.variant === variant);
        const filled = new Map<string, number>();
        for (const result of all) for (const [key, field] of Object.entries(result.fields)) if (field.value !== undefined) filled.set(key, (filled.get(key) ?? 0) + 1);
        const usual = new Set([...filled].filter(([, count]) => count >= NEARLY_ALWAYS * all.length).map(([key]) => key));
        const ranked = left.map((pair) => ({ pair, rank: doubtRank(current.get(pair.record.id), usual) }));
        ranked.sort((a, b) => b.rank[0] - a.rank[0] || b.rank[1] - a.rank[1]);
        picks.set(variant, (ranked[0] as { pair: Pair }).pair);
      }
    }
    return picks;
  };

  const firsts = new Map([...kinds].map(([variant, pairs]) => [variant, pairs[0] as Pair]));
  const firstIds = new Set([...firsts.values()].map((pair) => pair.record.id));
  const one = teach(base, rulesResults, firsts);
  const oneResults = reader.apply(one.mapping);
  const misses: Misses = new Map();
  const first = scoreRest(matched.pairs, oneResults, fieldsOf, firstIds, misses);
  const firstActions = new Map([...kinds.keys()].map((variant) => {
    const correction = one.corrections.get(variant);
    return [variant, (reading.templates[variant] === choice.get(variant) ? 0 : 1) + (correction ? actionsOf(correction) : 0)];
  }));
  const oneBy = byRecord(oneResults);
  const readsBack = (results: ReadonlyMap<string, RecordResult>, pair: Pair, values: Readonly<Record<string, unknown>>): boolean => {
    const result = results.get(pair.record.id);
    const fields = fieldsOf(pair.record.variant);
    return Boolean(result && fields && Object.entries(values).every(([key, value]) => {
      const type = fields.get(key)?.type;
      return type !== undefined && sameValue(value, result.fields[key]?.value, type, key);
    }));
  };
  const readBack = [...firsts].filter(([variant, pair]) => readsBack(oneBy, pair, one.corrections.get(variant)?.taught ?? {})).length;

  const steps = {} as Record<Order, TeachScore[]>;
  const actions = {} as Record<Order, number[][]>;
  for (const order of ORDERS) {
    let mapping = one.mapping;
    let results = oneResults;
    const examples = new Map([...firsts].map(([variant, pair]) => [variant, new Set([pair.record.id])]));
    const spent = new Map(firstActions);
    steps[order] = [first];
    actions[order] = [[...spent.values()]];
    for (let step = 2; step <= EXAMPLES; step++) {
      const picks = nextPicks(order, results, examples, step);
      const taught = teach(mapping, results, picks);
      mapping = taught.mapping;
      for (const [variant, correction] of taught.corrections) spent.set(variant, (spent.get(variant) ?? 0) + actionsOf(correction));
      for (const [variant, pair] of picks) examples.get(variant)?.add(pair.record.id);
      results = reader.apply(mapping);
      steps[order].push(scoreRest(matched.pairs, results, fieldsOf, new Set([...examples.values()].flatMap((ids) => [...ids]))));
      actions[order].push([...spent.values()]);
    }
  }

  const noisyOne = teach(base, rulesResults, firsts, true);
  const noisyResults = reader.apply(noisyOne.mapping);
  const noisyBy = byRecord(noisyResults);
  const firstExamples = new Map([...firsts].map(([variant, pair]) => [variant, new Set([pair.record.id])]));
  const second = nextPicks('doubt', noisyResults, firstExamples, 2);
  const noisyTwo = teach(noisyOne.mapping, noisyResults, second);
  const noisyTwoBy = byRecord(reader.apply(noisyTwo.mapping));
  let harmful = 0;
  let brokenAtOnce = 0;
  let brokenNext = 0;
  let doubted = 0;
  for (const [variant, { key, wrong }] of noisyOne.wrong) {
    const changed = (kinds.get(variant) ?? []).slice(1).filter((pair) => JSON.stringify(noisyBy.get(pair.record.id)?.fields[key]?.value) !== JSON.stringify(oneBy.get(pair.record.id)?.fields[key]?.value));
    if (!changed.length) continue;
    harmful++;
    const pair = firsts.get(variant) as Pair;
    if (!readsBack(noisyBy, pair, { [key]: wrong })) brokenAtOnce++;
    else if (!readsBack(noisyTwoBy, pair, { [key]: wrong })) brokenNext++;
    else if (changed.filter((each) => noisyBy.get(each.record.id)?.fields[key]?.status !== 'ok').length * 2 >= changed.length) doubted++;
  }
  const noise: NoiseRun = {
    kinds: noisyOne.wrong.size,
    clean: first,
    noisy: scoreRest(matched.pairs, noisyResults, fieldsOf, firstIds),
    noisyThenRight: scoreRest(matched.pairs, [...noisyTwoBy.values()], fieldsOf, new Set([...firstIds, ...[...second.values()].map((pair) => pair.record.id)])),
    harmful, brokenAtOnce, brokenNext, doubted,
  };
  return { kinds: kinds.size, rules: scoreRest(matched.pairs, rulesResults, fieldsOf, firstIds), steps, actions, readBack, misses, noise };
}
