import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { StatblockTemplate } from '../../../src/atlasModel/statblocks/model/templateTypes';
import { parseTemplate } from '../../../src/atlasModel/statblocks/format/parseTemplate';
import { schemaTemplate } from '../../../src/bookSchema/schemaTemplate';
import { readSchema } from '../../../src/bookSchema/bookSchema';
import { shapeOf, valueParts } from '../../../src/bookSchema/valueParts';
import type { Glyph } from '../../../src/bookSchema/frameWords';
import type { SchemaBlock, SchemaItem } from '../../../src/bookSchema/schemaTypes';
import type { BookLine } from '../../../src/detect/detectTypes';
import type { BoxPart } from '../../../src/textReader/teach/boxes/boxTypes';
import { pairUp } from '../unknownMatch';
import { templateOf } from '../unknownScore';
import { onCovered, unknownBooks, wanted, type UnknownStatblock } from '../unknownTruth';
import { lossOf, scoreBlock, type AtomResult, type Loss } from './measure';
import { atomsOf, type PrintedLabels } from './truthAtoms';

/** The schema prototype on the kept books: `node run.js <hash,…> <truth|1|2|3|8> [engine]`, printing one row per book and writing each value that is not its own. */

interface Kept { parts: BoxPart[]; fields: Record<string, unknown>; doubts: string[] }
interface RawSpan { text: string; bbox: number[]; size: number; invisible: boolean; xs: [number, number][] }
interface Cache { hash: string; lines: BookLine[]; frames: Record<string, Kept[]>; oracle: Kept[]; raw: Record<string, { spans: RawSpan[] }>; glyphs: Record<string, (Glyph[] | null)[] | null>; truth?: { template: string; statblocks: UnknownStatblock[] } }

const BASE = process.env.ATLAS_SCHEMA_DIR ?? '';
const [hashes = '', source = 'truth', engine = 'schema', out = ''] = process.argv.slice(2);
const labelFile = JSON.parse(readFileSync(path.join(BASE, process.env.ATLAS_SCHEMA_LABELS ?? 'labels-dev.json'), 'utf8')) as Record<string, PrintedLabels | string>;
const patches = JSON.parse(readFileSync(path.join(BASE, 'truth-patches.json'), 'utf8')) as Record<string, Record<string, { fields: Record<string, unknown>; anyOf?: Record<string, unknown[]> }>>;

function labelsOf(hash: string): PrintedLabels {
  const own = labelFile[hash];
  return typeof own === 'string' ? (labelFile[own] as PrintedLabels) : own ?? {};
}

const inside = (parts: readonly BoxPart[], page: number, x: number, y: number): boolean => parts.some((part) => part.page === page && x >= part.rect[0] && x <= part.rect[2] && y >= part.rect[1] && y <= part.rect[3]);

/** The page's own words inside the frame, as the PDF gives them, by line; a gap wider than the text is no neighbour. */
function printedLines(cache: Cache, parts: readonly BoxPart[]): string[][] {
  const lines: { text: string; x0: number; x1: number; y: number; size: number }[][] = [];
  const seen = new Set<string>();
  for (const page of new Set(parts.map((part) => part.page))) {
    for (const span of cache.raw[page]?.spans ?? []) {
      if (span.invisible) continue;
      const chars = [...span.text];
      let at = 0;
      for (const word of span.text.split(/(\s+)/)) {
        const from = at;
        at += [...word].length;
        if (!word.trim()) continue;
        const x0 = span.xs[from]?.[0] ?? span.bbox[0] ?? 0;
        const x1 = span.xs[Math.min(at, chars.length) - 1]?.[1] ?? span.bbox[2] ?? 0;
        const y = ((span.bbox[1] ?? 0) + (span.bbox[3] ?? 0)) / 2;
        const key = `${word}:${Math.round(x0 / 2)}:${Math.round(y / 2)}`;
        if (!inside(parts, page, (x0 + x1) / 2, y) || seen.has(key)) continue;
        seen.add(key);
        const last = lines.at(-1)?.at(-1);
        const placed = { text: word, x0, x1, y, size: span.size };
        if (last && Math.abs(last.y - y) < 0.3 * span.size && x0 - last.x1 < 0.8 * span.size && x0 >= last.x0) lines.at(-1)?.push(placed);
        else lines.push([placed]);
      }
    }
  }
  return lines.map((line) => line.map((word) => word.text));
}

const text = (value: unknown): string => (typeof value === 'string' ? value : typeof value === 'number' ? String(value) : JSON.stringify(value ?? ''));

/** Today's fields as items: each under its template key, so its label is right by definition where the key is. */
function pouredBlock(kept: Kept | undefined, template: StatblockTemplate | null): SchemaBlock {
  const items = Object.entries(kept?.fields ?? {}).flatMap(([key, value]): SchemaItem[] => {
    const doubt = kept?.doubts.some((each) => each === key || each.startsWith(`${key}.`)) ? 'doubt' : null;
    const item = (label: string, shown: string, parts: SchemaItem['parts'] = [], kind: SchemaItem['kind'] = 'value'): SchemaItem => ({ kind, property: key, label, value: shown, parts, heading: null, doubt });
    if (key === 'name') return [{ ...item('', text(value)), kind: 'name', label: null }];
    if (Array.isArray(value) && value.length > 0 && value.every((each) => typeof each === 'number' || each === null)) return value.map((score, at) => item(template?.fields.find((field) => field.key === key)?.slots?.[at] ?? String(at), text(score)));
    if (Array.isArray(value) && value.some((each) => each && typeof each === 'object' && 'name' in each)) return value.map((each: { name?: unknown; desc?: unknown; text?: unknown }) => item(text(each.name), text(each.desc ?? each.text ?? ''), [], 'entry'));
    if (value && typeof value === 'object') {
      const pairs = (Array.isArray(value) ? value : [value]).flatMap((each) => (each && typeof each === 'object' ? Object.entries(each as Record<string, unknown>) : []));
      return [item(key, pairs.map((pair) => pair.join(' ')).join(', '), pairs.map(([label, own]) => ({ label, value: text(own) })))];
    }
    return [item(key, text(value))];
  });
  return { items };
}

interface Reading { name: string; slots: { text: string }[]; pairs: { label: string; printed: string; value: string }[]; entries: { head: string | null; name: string; desc: string }[]; free: { text: string }[]; cells: { label: string; value: unknown }[] }

/** Today's reading of the statblock before it is poured into a template: every pair, entry, line and text it told apart. */
function unpouredBlock(reading: Reading | undefined): SchemaBlock {
  const item = (kind: SchemaItem['kind'], property: string, label: string | null, value: string, heading: string | null = null): SchemaItem => ({ kind, property, label, value, parts: kind === 'text' || kind === 'value' ? valueParts(value, shapeOf([value, value])) : [], heading, doubt: null });
  if (!reading) return { items: [] };
  return { items: [
    item('name', 'name', null, reading.name),
    ...reading.slots.map((slot, at) => item('text', `slot:${at}`, null, slot.text)),
    ...reading.pairs.map((pair) => item('value', `label:${pair.label}`, pair.label === '_rest' ? null : pair.printed, pair.value)),
    ...reading.cells.map((cell) => item('value', `label:${cell.label}`, cell.label, text(cell.value))),
    ...reading.entries.map((entry) => item('entry', `entries:${entry.head ?? ''}`, entry.name, entry.desc, entry.head)),
    ...reading.free.map((free, at) => item('text', `free:${at}`, null, free.text)),
  ] };
}

/** Controls that must score badly: every line of the page as a value, everything as one text, and the engine's own values each under its neighbour's label. */
function control(kind: string, block: SchemaBlock, lines: readonly (readonly string[])[]): SchemaBlock {
  const plain = (value: string, index: number): SchemaItem => ({ kind: index === 0 ? 'name' : 'value', property: `line:${index}`, label: null, value, parts: [], heading: null, doubt: null });
  if (kind === 'lines') return { items: lines.map((line, index) => plain(line.join(' '), index)) };
  // Every run of up to six words of a line, each as a value: finds nearly everything, and says it many times.
  if (kind === 'spam') return { items: lines.flatMap((line) => line.flatMap((_, from) => [1, 2, 3, 4, 5, 6].flatMap((count) => (from + count <= line.length ? [line.slice(from, from + count).join(' ')] : [])))).map((value, index) => plain(value, index + 1)) };
  if (kind === 'blob') return { items: [plain(lines.flat().join(' '), 1)] };
  const values = block.items.filter((item) => item.label !== null);
  return { items: block.items.map((item) => (item.label === null ? item : { ...item, label: values[(values.indexOf(item) + 1) % values.length]?.label ?? null })) };
}

/** What Atlas uses beyond showing it, by the truth's keys, and the words a label says it with in any game. */
const ROLES: Readonly<Record<string, { keys: readonly string[]; words: RegExp }>> = {
  name: { keys: ['name'], words: /^$/ },
  'hit points': { keys: ['hp', 'hits_total', 'health', 'sdp'], words: /^(hp|hit points?|hits?( total)?|health|life|total hit points|sdp)$/ },
  armour: { keys: ['ac', 'armor', 'defense_class'], words: /^(ac|armou?r( class)?( head body)?|defen[cs]e( class)?|ap)$/ },
  initiative: { keys: ['initiative'], words: /^(init(iative)?( bonus)?)$/ },
  size: { keys: ['size'], words: /^size$/ },
  level: { keys: ['level', 'cr', 'hit_dice'], words: /^(level|lvl|cr|challenge( rating)?|hd|hit dice)$/ },
};

interface Row { hash: string; statblocks: number; found: number; frames: number; results: AtomResult[]; loss: Loss; keys: number; keysRight: number; keysFound: number; failed: Map<string, number>; items: number; doubted: number; ms: number; perKey: Map<string, { all: number; properties: Map<string, number> }>; roles: Record<string, { all: number; right: number; proposed: number }> }

const notes: string[] = [];

/** Each role over the book: right as proposed from the label's words alone, and right once the user pointed at it on the first statblock that prints it. */
function rolesOf(row: Row, blocks: readonly { results: readonly AtomResult[]; block: SchemaBlock }[]): void {
  for (const [role, { keys, words }] of Object.entries(ROLES)) {
    const key = keys.find((each) => blocks.some(({ results }) => results.some((result) => result.atom.key === each)));
    if (!key) continue;
    const all = blocks.flatMap(({ results, block }) => results.filter((result) => result.atom.key === key).map((result) => ({ result, block })));
    const held = (result: AtomResult): boolean => result.capture === 'own' || result.capture === 'mislabelled';
    const pointed = all.find(({ result }) => held(result))?.result.property?.replace(/\/$/, '');
    // Proposed: the property most statblocks have under one of the role's words.
    const named = new Map<string, number>();
    for (const { block } of all) for (const item of block.items) if (item.label && words.test(item.label.toLowerCase().replace(/[^a-z#]+/g, ' ').trim())) named.set(item.property, (named.get(item.property) ?? 0) + 1);
    const proposed = role === 'name' ? 'name' : [...named].sort((a, b) => b[1] - a[1])[0]?.[0];
    const right = (property: string | undefined): number => all.filter(({ result }) => held(result) && property !== undefined && result.property?.replace(/\/$/, '') === property).length;
    row.roles[role] = { all: all.length, proposed: right(proposed), right: Math.max(right(pointed), right(proposed)) };
  }
}

function patched(hash: string, truth: UnknownStatblock): UnknownStatblock {
  const own = patches[hash]?.[truth.id];
  return own ? { ...truth, fields: own.fields, anyOf: own.anyOf ?? {} } : truth;
}

function run(hash: string): Row {
  const cache = JSON.parse(readFileSync(path.join(BASE, 'cache', `${hash}.json`), 'utf8')) as Cache;
  // A book of the corpus kept with its golden stands for one with a truth of its own.
  const book = cache.truth ? { hash, pdf: '', system: null, covered: null, unscoredKeys: new Set<string>(), ...cache.truth } : unknownBooks([hash])[0];
  if (!book) throw new Error(hash);
  const truths = wanted(book).map((truth) => patched(hash, truth));
  const template = templateOf(book.template);
  const kept: Kept[] = source === 'truth' ? truths.map((truth, at) => ({ parts: [...truth.parts], fields: cache.oracle[at]?.fields ?? {}, doubts: cache.oracle[at]?.doubts ?? [] })) : cache.frames[source] ?? [];
  const glyphs = (page: number, span: number): readonly Glyph[] | null => cache.glyphs[page]?.[span] ?? null;
  const readings = engine === 'unpoured' ? JSON.parse(readFileSync(path.join(BASE, 'cache', `${hash}.readings.json`), 'utf8')) as Reading[] : [];
  const began = performance.now();
  const blocks = engine === 'today' || engine === 'unpoured' ? [] : process.env.SINGLE ? kept.flatMap((each) => readSchema(cache.lines, [each], glyphs).blocks) : readSchema(cache.lines, kept, glyphs).blocks;
  const ms = performance.now() - began;
  const found = source === 'truth' ? new Map(truths.map((_, at) => [at, at])) : pairUp(kept, truths);
  const labels = labelsOf(hash);
  const row: Row = { hash, statblocks: truths.length, found: found.size, frames: kept.filter((each) => onCovered(book, each.parts)).length, results: [], loss: { printed: 0, lost: 0, twice: 0, neighbours: 0, kept: 0 }, keys: 0, keysRight: 0, keysFound: 0, failed: new Map(), items: 0, doubted: 0, ms, perKey: new Map(), roles: {} };
  const judged: { results: readonly AtomResult[]; block: SchemaBlock }[] = [];
  truths.forEach((truth, at) => {
    const frame = found.get(at);
    const printed = frame === undefined ? [] : printedLines(cache, kept[frame]?.parts ?? []);
    const read = frame === undefined ? { items: [] } : engine === 'today' ? pouredBlock(kept[frame], template) : engine === 'unpoured' ? unpouredBlock(readings[frame]) : blocks[frame] ?? { items: [] };
    const block = engine === 'today' || engine === 'schema' || engine === 'unpoured' || frame === undefined ? read : control(engine, read, printed);
    const own = engine === 'today' ? Object.fromEntries(Object.keys(labels).map((key) => [key, [key]])) : labels;
    const results = scoreBlock(atomsOf(truth, template, own), block);
    if (frame !== undefined) {
      const loss = lossOf(printed, block);
      row.loss = { printed: row.loss.printed + loss.printed, lost: row.loss.lost + loss.lost, twice: row.loss.twice + loss.twice, neighbours: row.loss.neighbours + loss.neighbours, kept: row.loss.kept + loss.kept };
      if (out && loss.lost + loss.twice > 0.02 * loss.printed) notes.push(`${hash} ${truth.id} ${truth.names[0] ?? ''} LOSS lost ${loss.lost} twice ${loss.twice} of ${loss.printed}`);
    }
    row.results.push(...results);
    judged.push({ results, block });
    row.items += block.items.length;
    row.doubted += block.items.filter((item) => item.doubt !== null).length;
    const keys = new Map<string, AtomResult[]>();
    for (const result of results) keys.set(result.atom.key.split('.')[0] ?? '', [...(keys.get(result.atom.key.split('.')[0] ?? '') ?? []), result]);
    for (const [key, all] of keys) {
      row.keys++;
      if (frame !== undefined) row.keysFound++;
      if (all.every((result) => result.capture === 'own')) row.keysRight++;
      else if (frame !== undefined && all.every((result) => result.capture !== 'lost')) row.failed.set(`${key} ${all.find((result) => result.capture !== 'own')?.capture ?? ''}`, (row.failed.get(`${key} ${all.find((result) => result.capture !== 'own')?.capture ?? ''}`) ?? 0) + 1);
      const seen = row.perKey.get(key) ?? { all: 0, properties: new Map<string, number>() };
      seen.all++;
      const property = all.find((result) => result.capture === 'own')?.property;
      if (property) seen.properties.set(property, (seen.properties.get(property) ?? 0) + 1);
      row.perKey.set(key, seen);
    }
    for (const result of results) if (out && result.capture !== 'own') notes.push(`${hash} ${truth.id} ${truth.names[0] ?? ''} ${result.atom.key} ${result.capture}${result.silent ? ' SILENT' : ''}: want ${(result.atom.own ? `${result.atom.own}: ` : '') + (result.atom.values[0] ?? '').slice(0, 90)} | shown ${result.shown.slice(0, 110)}`);
    if (out) notes.push(...block.items.map((item) => `    ${hash} ${truth.id} [${item.property}] ${item.label ?? ''} = ${item.value.slice(0, 120)}${item.parts.length ? ` {${item.parts.map((part) => `${part.label ?? ''}:${part.value}`).join('|').slice(0, 80)}}` : ''}${item.doubt ? ` ?${item.doubt}` : ''}`));
  });
  rolesOf(row, judged);
  if (process.env.TEMPLATE && engine === 'schema') {
    const made = schemaTemplate(hash, blocks);
    const parsed = parseTemplate(JSON.parse(JSON.stringify(made.template)));
    const letters = (value: string): number => value.replace(/[^\p{L}\p{N}]+/gu, '').length;
    const said = blocks.flatMap((block) => block.items).filter((item) => item.kind !== 'heading' && item.kind !== 'value').reduce((sum, item) => sum + letters(`${item.label ?? ''}${item.value}`), 0) + blocks.flatMap((block) => block.items).filter((item) => item.kind === 'value').reduce((sum, item) => sum + letters(item.value), 0);
    const strings = (value: unknown): string[] => (typeof value === 'string' || typeof value === 'number' ? [String(value)] : Array.isArray(value) ? value.flatMap(strings) : value && typeof value === 'object' ? Object.values(value).flatMap(strings) : []);
    const kept = made.statblocks.reduce((sum, values) => sum + letters(strings(values).join('')), 0);
    const counts = made.template.fields.map((field) => made.statblocks.filter((values) => values[field.key] !== undefined).length);
    console.log(`  template ${hash}: ${parsed.status}, ${made.template.fields.length} fields (${counts.filter((count) => count >= 0.5 * blocks.length).length} in half the statblocks, ${counts.filter((count) => count === 1).length} in one alone), letters kept ${percent(kept, said)}`);
  }
  return row;
}

const percent = (part: number, whole: number): string => (whole ? ((100 * part) / whole).toFixed(1) : '-').padStart(6);
const count = (row: Row, capture: string): number => row.results.filter((result) => result.capture === capture).length;
const rows = hashes.split(',').map(run);
const consistent = (row: Row): [number, number] => [...row.perKey.values()].reduce<[number, number]>(([most, all], key) => [most + Math.max(0, ...key.properties.values()), all + key.all], [0, 0]);

console.log(`engine ${engine}, frames ${source}\nbook      found/of  junk  atoms    own  mislab within buried   lost silent | keys   ok | lost%  twice% order% | same property | keys ok of found`);
const print = (name: string, own: readonly Row[]): void => {
  const sum = (value: (row: Row) => number): number => own.reduce((total, row) => total + value(row), 0);
  const atoms = sum((row) => row.results.length);
  console.log(`${name.padEnd(9)} ${String(sum((row) => row.found)).padStart(4)}/${String(sum((row) => row.statblocks)).padEnd(4)} ${String(sum((row) => row.frames - row.found)).padStart(3)} ${String(atoms).padStart(6)} ${['own', 'mislabelled', 'within', 'buried', 'lost'].map((capture) => percent(sum((row) => count(row, capture)), atoms)).join(' ')} ${String(sum((row) => row.results.filter((result) => result.silent).length)).padStart(5)} | ${String(sum((row) => row.keys)).padStart(4)} ${percent(sum((row) => row.keysRight), sum((row) => row.keys))} | ${percent(sum((row) => row.loss.lost), sum((row) => row.loss.printed))} ${percent(sum((row) => row.loss.twice), sum((row) => row.loss.printed))} ${percent(sum((row) => row.loss.kept), sum((row) => row.loss.neighbours))} | ${percent(sum((row) => consistent(row)[0]), sum((row) => consistent(row)[1]))} | ${percent(sum((row) => row.keysRight), sum((row) => row.keysFound))}`);
};
for (const row of rows) print(row.hash, [row]);
print('all', rows);
const mean = rows.reduce((sum, row) => sum + row.keysRight / Math.max(1, row.keys), 0) / rows.length;
console.log(`mean over books: keys right ${(100 * mean).toFixed(1)}, atoms own ${(100 * rows.reduce((sum, row) => sum + count(row, 'own') / Math.max(1, row.results.length), 0) / rows.length).toFixed(1)}`);
// What one gesture for the book could mend at most: "this is the X", shown on one statblock and carried to every found statblock whose X fails the same way while its words are in the reading.
const gestures = (row: Row, count: number): number => {
  const groups = new Map<string, number>();
  for (const [key, all] of row.failed) groups.set(key, all);
  return [...groups.values()].sort((a, b) => b - a).slice(0, count).reduce((sum, each) => sum + each, 0);
};
if (process.env.GESTURES) {
  console.log('book: keys right now, after one, after three gestures at most; the largest groups');
  for (const row of rows) console.log(`  ${row.hash.padEnd(28)} ${percent(row.keysRight, row.keys)} ${percent(row.keysRight + gestures(row, 1), row.keys)} ${percent(row.keysRight + gestures(row, 3), row.keys)}  ${[...row.failed].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([key, all]) => `${key} ${all}`).join(', ')}`);
  const all = rows.reduce((sum, row) => sum + row.keys, 0);
  console.log(`  all ${percent(rows.reduce((sum, row) => sum + row.keysRight, 0), all)} ${percent(rows.reduce((sum, row) => sum + row.keysRight + gestures(row, 1), 0), all)} ${percent(rows.reduce((sum, row) => sum + row.keysRight + gestures(row, 3), 0), all)}; items shown ${rows.reduce((sum, row) => sum + row.items, 0)}, doubted ${rows.reduce((sum, row) => sum + row.doubted, 0)}; read in ${rows.map((row) => Math.round(row.ms)).join(' ')} ms`);
}
const judged = rows.flatMap((row) => row.results);
const short = (result: AtomResult): boolean => result.atom.kind !== 'entry' && (result.atom.values[0]?.length ?? 0) <= 40;
console.log(`silent ${judged.filter((result) => result.silent).length}: short values ${judged.filter((result) => result.silent && short(result) && result.atom.kind !== 'name').length}, names ${judged.filter((result) => result.silent && result.atom.kind === 'name').length}, texts ${judged.filter((result) => result.silent && !short(result)).length}; right but doubted ${judged.filter((result) => result.falseDoubt).length} of ${judged.filter((result) => result.capture === 'own').length}`);
const roles = Object.keys(ROLES).map((role) => {
  const own = rows.flatMap((row) => row.roles[role] ?? []);
  const sum = (key: 'all' | 'right' | 'proposed'): number => own.reduce((total, each) => total + each[key], 0);
  return `${role} ${percent(sum('proposed'), sum('all')).trim()} -> ${percent(sum('right'), sum('all')).trim()} (${sum('all')} in ${own.length} books)`;
});
console.log(`roles, right by the label's words -> after pointing once: ${roles.join('; ')}`);
if (process.env.ROLES) for (const row of rows) console.log(`  ${row.hash} ${Object.entries(row.roles).map(([role, each]) => `${role} ${each.proposed}/${each.right}/${each.all}`).join(', ')}`);
if (out) writeFileSync(out, `${notes.join('\n')}\n`);
