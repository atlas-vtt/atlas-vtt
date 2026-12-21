import type { FieldValue } from '../../atlasModel/statblocks/model/templateTypes';
import type { RecordReading, ScoreCells } from '../align/readingTypes';
import { normKey } from '../../detect/textNorm';
import type { SpanId } from '../../pipeline/analysisTypes';
import type { ScoreTable } from '../model/templateModel';
import type { Drafts, FillContext } from './drafts';
import { DOUBT } from '../../rules/weights';

/**
 * Score tables (§6.5 "Score rows"): each slot's score from the numbers on its row ("Str 10 +0 +0")
 * or from its label pair ("12 STR"). Reading two is the modifier column where the book prints one
 * (5E: ⌊(score − 10) / 2⌋); a column bound to a pairs field ("Save" → saves) is written only where
 * the book's number differs from the modifier.
 */

function modifier(score: number): number {
  return Math.floor((score - 10) / 2);
}

function cellsFor(slot: string, reading: RecordReading): ScoreCells | undefined {
  const key = normKey(slot);
  return reading.cells.find((cell) => cell.label === key || cell.label === key.slice(0, 3));
}

function fromPairs(slot: string, reading: RecordReading): number | null {
  const key = normKey(slot);
  const pair = reading.pairs.find((entry) => entry.label === key || entry.label === key.slice(0, 3));
  const match = /^[+\-\u2212\u2013]?\d+/.exec(pair?.value ?? '');
  return match ? Number(match[0].replace(/[\u2212\u2013]/, '-')) : null;
}

function fillTable(table: ScoreTable, reading: RecordReading, drafts: Drafts): void {
  const scores: (number | null)[] = [];
  const sources = new Set<SpanId>();
  let modsChecked = 0;
  let modsWrong = 0;
  const saves: FieldValue[] = [];
  const modColumn = table.columns.findIndex((column) => column.formula && !column.field);
  const pairColumn = table.columns.findIndex((column) => column.field);
  table.slots.forEach((slot, index) => {
    const cells = cellsFor(slot, reading);
    if (cells?.numbers.length) {
      const [score = 0, ...rest] = cells.numbers;
      scores.push(score);
      for (const span of cells.spans) sources.add(span);
      const mod = modColumn >= 0 ? rest[modColumn] : undefined;
      if (mod !== undefined) {
        modsChecked++;
        if (mod !== modifier(score)) modsWrong++;
      }
      const save = pairColumn >= 0 ? rest[pairColumn] : undefined;
      const key = table.slotKeys[index];
      if (save !== undefined && key && save !== (mod ?? modifier(score))) saves.push({ [key]: save });
      return;
    }
    scores.push(fromPairs(slot, reading));
    for (const pair of reading.pairs) if (normKey(slot).startsWith(pair.label)) for (const span of pair.spans) sources.add(span);
  });
  if (scores.every((score) => score === null)) return;
  const complete = scores.every((score) => score !== null);
  const factors = [
    complete ? { sentence: `Every slot (${table.slots.join(', ')}) has its number.`, effect: 1 } : { sentence: 'Some slots have no number.', effect: DOUBT },
  ];
  if (modsChecked) {
    factors.push(modsWrong ? { sentence: `${modsWrong} printed modifier${modsWrong === 1 ? ' does' : 's do'} not follow from the score.`, effect: DOUBT } : { sentence: 'Every printed modifier follows from its score.', effect: 1 });
  }
  const sourceList = [...sources];
  drafts.put({ key: table.field, value: scores.map((score) => score ?? null), text: scores.join(', '), sources: sourceList, origin: 'label', agreed: complete && modsWrong === 0, factors });
  const pairField = pairColumn >= 0 ? table.columns[pairColumn]?.field : undefined;
  if (pairField && saves.length) {
    drafts.put({
      key: pairField, value: saves, text: saves.map((save) => JSON.stringify(save)).join(', '), sources: sourceList, origin: 'label', agreed: complete && modsWrong === 0,
      factors: [{ sentence: 'Only the numbers that differ from the modifier are written.', effect: 1 }],
    });
  }
}

/** Pairs printed with a score slot's label ("Con +4") keyed as the template keys that slot (`constitution`), in every pairs field. */
function slotKeyed(context: FillContext, table: ScoreTable, drafts: Drafts): void {
  const keys = new Map(table.slots.flatMap((slot, index): [string, string][] => [[normKey(slot), table.slotKeys[index] ?? ''], [normKey(slot).slice(0, 3), table.slotKeys[index] ?? '']]));
  for (const [key, field] of context.parts.model.fields) {
    const draft = field.type === 'pairs' ? drafts.get(key) : undefined;
    if (!draft || !Array.isArray(draft.value)) continue;
    const value = draft.value.map((item) => (item && typeof item === 'object' && !Array.isArray(item) ? Object.fromEntries(Object.entries(item).map(([name, number]) => [keys.get(name) || name, number])) : item));
    drafts.replace({ ...draft, value });
  }
}

export function fillScores(context: FillContext, reading: RecordReading, drafts: Drafts): void {
  for (const table of context.parts.model.scores) {
    fillTable(table, reading, drafts);
    slotKeyed(context, table, drafts);
  }
}
