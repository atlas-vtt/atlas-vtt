import type { BookLine } from '../detect/detectTypes';
import type { BoxPart } from '../textReader/teach/boxes/boxTypes';
import { withDoubts } from './doubts';
import { evidenceOf, keyOf, lineText, linesOf, textOf } from './bookEvidence';
import { flowsOf, type Flow } from './frameColumns';
import { frameRows, rowOf, type GlyphsOf, type Row, type Word } from './frameWords';
import { draftsOf, withoutTails, type Draft } from './readItems';
import type { SchemaBlock, SchemaItem } from './schemaTypes';
import { valueParts, type PropertyShape, shapeOf } from './valueParts';

/** The statblocks of one kind read by what they print: their name, and one schema of labels, entries and lines for all of them. */

export interface FrameName { readonly words: readonly Word[]; readonly rest: readonly Word[] }

const sized = (words: readonly Word[]): number => Math.max(0, ...words.filter((word) => /\p{L}/u.test(word.text)).map((word) => word.size));

/** Lines at the head of the frame that other statblocks print word for word are no name (a maker's name over ten machines). */
function headLines(flows: readonly Flow[]): { flow: number; row: number; text: string; words: readonly Word[] }[] {
  const out: { flow: number; row: number; text: string; words: readonly Word[] }[] = [];
  for (const [flow, own] of flows.entries()) {
    if (own.kind !== 'rows') break;
    linesOf(own.rows, own.right).forEach((line, row) => out.push({ flow, row, text: lineText(line), words: line.row.words.slice(line.start) }));
    if (out.length >= 4) break;
  }
  return out.slice(0, 5);
}

/** The size of most of the frame's words. */
function bodySize(flows: readonly Flow[]): number {
  const sizes = flows.flatMap((flow) => (flow.kind === 'rows' ? flow.rows.flatMap((row) => row.words.map((word) => word.size)) : [])).sort((a, b) => a - b);
  return sizes[Math.floor(sizes.length / 2)] ?? 9;
}

interface NameAt { readonly flow: number; readonly row: number; readonly rows: number; readonly name: readonly Word[]; readonly label: readonly Word[]; readonly rest: readonly Word[] }

const styleOf = (words: readonly Word[]): string => {
  const word = words.find((each) => /\p{L}/u.test(each.text));
  return word ? `${word.face}|${word.bold}|${word.italic}|${word.color}|${Math.round(word.size)}` : '';
};

function nameOf(flows: readonly Flow[], heads: ReadonlyMap<string, number>, common: ReadonlySet<string>, style?: string): NameAt | null {
  const lines = headLines(flows);
  const own = lines.filter((line) => (heads.get(keyOf(line.text)) ?? 0) < 2 && /\p{L}{2}/u.test(line.text));
  const top = own[0];
  if (!top) return null;
  const largest = Math.max(...own.map((line) => sized(line.words)));
  const chosen = own.find((line) => styleOf(line.words) === style) ?? (sized(top.words) >= 0.6 * largest ? top : own.find((line) => sized(line.words) >= 0.97 * largest && !common.has(keyOf(line.text))) ?? top);
  const size = sized(chosen.words);
  let words = chosen.words;
  // "Name  Old Tom   rep 5": the line's largest run is the name, the words around it are values of their own.
  const small = words.findIndex((word) => word.size >= 0.75 * size && /\p{L}/u.test(word.text));
  const label = words.slice(0, Math.max(0, small));
  words = words.slice(label.length);
  // "Old Tom, level 8, health 50": the statblock goes on in the line of its name.
  const string = words.findIndex((word, at) => at > 0 && words[at - 1]?.text.endsWith(',') === true && /^\p{L}/u.test(word.text) && /^\d/.test(words[at + 1]?.text ?? ''));
  const first = words[0];
  const prose = words.findIndex((word, at) => at > 0 && first !== undefined && words.length - at >= 4 && (word.bold !== first.bold || word.face !== first.face) && /[\p{L}\u2013-]/u.test(word.text) && !word.text.startsWith('('));
  const cuts = [string, prose].filter((at) => at > 0);
  const end = cuts.length > 0 ? Math.min(...cuts) : words.findIndex((word, at) => at > 0 && ((common.has(keyOf(word.text)) && (word.size !== words[0]?.size || word.bold !== words[0].bold)) || (word.size < 0.8 * size && /[\p{L}\d]/u.test(word.text)) || word.x0 - (words[at - 1]?.x1 ?? 0) > 2.5 * size));
  let name = end > 0 ? words.slice(0, end) : words;
  const rest = end > 0 ? words.slice(end) : [];
  let rows = 1;
  const next = lines.find((line) => line.flow === chosen.flow && line.row === chosen.row + 1);
  const [a, b] = [name[0], next?.words[0]];
  if (rest.length === 0 && next && a && b && b.size >= 0.95 * size && a.bold === b.bold && a.color === b.color && size > 1.15 * bodySize(flows)) {
    name = [...name, ...next.words];
    rows = 2;
  }
  return { flow: chosen.flow, row: chosen.row, rows, name, label, rest };
}

const bracket = (words: readonly Word[]): number => words.findIndex((word, at) => at > 0 && word.text.startsWith('('));

function clean(text: string): string {
  return text.replace(/^[\s:.;,|\u2022]+(?!\d)|[\s;,|\u2022]+$/gu, '').trim();
}

export interface SchemaRead {
  readonly blocks: readonly SchemaBlock[];
}

/** A bullet drawn as a letter of a font that draws nothing else is a mark, not a word. */
function withoutLetterMarks(rows: readonly (readonly Row[])[]): Row[][] {
  const faces = new Map<string, Map<string, number>>();
  for (const word of rows.flat().flatMap((row) => row.words)) {
    const seen = faces.get(word.face) ?? new Map<string, number>();
    seen.set(word.text, (seen.get(word.text) ?? 0) + 1);
    faces.set(word.face, seen);
  }
  const marks = new Set([...faces].filter(([, seen]) => seen.size <= 2 && [...seen].every(([text]) => text.length === 1) && [...seen.values()].some((count) => count >= 3)).map(([face]) => face));
  if (marks.size === 0) return rows.map((own) => [...own]);
  return rows.map((own) => own.map((row) => ({ ...row, words: row.words.map((word) => (marks.has(word.face) ? { ...word, symbol: true } : word)) })));
}

export function readSchema(lines: readonly BookLine[], frames: readonly { readonly parts: readonly BoxPart[] }[], glyphs: GlyphsOf): SchemaRead {
  const flows = withoutLetterMarks(frames.map((frame) => frameRows(lines, frame.parts, glyphs))).map((rows) => flowsOf(rows));
  const heads = new Map<string, number>();
  for (const own of flows) for (const key of new Set(headLines(own).map((line) => keyOf(line.text)))) heads.set(key, (heads.get(key) ?? 0) + 1);
  const first = evidenceOf(flows);
  const guessed = flows.map((own) => nameOf(own, heads, first.common));
  // Most names of a kind are set alike: where one is not, the head line that is takes its place.
  const styles = new Map<string, number>();
  for (const name of guessed) if (name) styles.set(styleOf(name.name), (styles.get(styleOf(name.name)) ?? 0) + 1);
  const [style, count] = [...styles].sort((a, b) => b[1] - a[1])[0] ?? ['', 0];
  const names = count >= 0.5 * frames.length && count >= 2 ? flows.map((own) => nameOf(own, heads, first.common, style)) : guessed;
  const tails = names.filter((name) => name && bracket(name.name) > 0).length >= 0.5 * frames.length;
  const bodies = flows.map((own, at): Flow[] => {
    const name = names[at];
    if (!name) return [...own];
    return own.flatMap((flow, index): Flow[] => {
      if (index !== name.flow || flow.kind !== 'rows') return [flow];
      const rows = flow.rows.filter((_, row) => row < name.row || row >= name.row + name.rows);
      const before = rows.filter((row) => row.y0 < (name.name[0]?.y0 ?? 0));
      const after = rows.slice(before.length);
      const beside = [...name.label, ...name.rest];
      return [before, beside.length > 0 ? [rowOf(flow.rows[0]?.part ?? 0, beside)] : [], after].flatMap((each) => (each.length > 0 ? [{ kind: 'rows' as const, rows: each, right: flow.right }] : []));
    });
  });
  const evidence = evidenceOf(bodies);
  const drafts = withoutTails(bodies.map((own) => draftsOf(own, evidence)));
  const shared = sharedLabels(drafts);
  const made = drafts.map((own, at): SchemaItem[] => {
    const name = names[at];
    const cut = name && tails ? bracket(name.name) : -1;
    const main = name ? (cut > 0 ? name.name.slice(0, cut) : name.name) : [];
    const tail = name && cut > 0 ? textOf(name.name.slice(cut)).split(/(?<=\))\s+(?=\()/) : [];
    const spelled = textOf(main).replace(/^(\d+\s*[.)]|[•*])\s*(?=\p{L})/u, '');
    return [
      ...(name ? [item('name', 'name', null, spelled, null, main.length === 0 ? 'no name' : null)] : []),
      ...tail.map((text, index) => item('text', `text:name:${index}`, null, text, null, null)),
      ...placed(own, shared),
    ];
  });
  return { blocks: withDoubts(withParts(made)) };
}

function item(kind: SchemaItem['kind'], property: string, label: string | null, value: string, heading: string | null, doubt: string | null): SchemaItem {
  return { kind, property, label, value, parts: [], heading, doubt };
}

/** A heading with nothing under it but one text is that text's label ("Skill bases" over the skills). */
function labelledTexts(drafts: readonly Draft[]): Draft[] {
  const out: Draft[] = [];
  for (let at = 0; at < drafts.length; at++) {
    const [draft, next, after] = [drafts[at], drafts[at + 1], drafts[at + 2]];
    if (draft?.kind === 'heading' && next?.kind === 'text' && (!after || after.kind === 'heading')) {
      out.push({ ...next, kind: 'value', label: draft.value, heading: null });
      at++;
    } else if (draft) out.push(draft);
  }
  return out;
}

/** Each draft under its property: a label's own name, an entry's heading, a line's place after the last label or heading. */
/** Labels that name a value in several statblocks, however few set them apart: one property, wherever they stand. */
function sharedLabels(drafts: readonly (readonly Draft[])[]): Set<string> {
  const seen = new Map<string, number>();
  for (const own of drafts) for (const key of new Set(own.filter((draft) => draft.label.length > 0 && !/\.$/.test(textOf(draft.label)) && draft.value.length <= 6).map((draft) => keyOf(textOf(draft.label))))) seen.set(key, (seen.get(key) ?? 0) + 1);
  return new Set([...seen].filter(([, count]) => count >= Math.max(2, 0.3 * drafts.length)).map(([key]) => key));
}

function placed(given: readonly Draft[], shared: ReadonlySet<string>): SchemaItem[] {
  const drafts = labelledTexts(given);
  let anchor = 'name';
  let nth = 0;
  return drafts.map((each) => {
    // A name with nothing after it is a line of its own.
    const draft: Draft = each.kind === 'entry' && each.value.length === 0 ? { ...each, kind: 'text', label: [], value: each.label } : each;
    const label = draft.label.length > 0 ? clean(textOf(draft.label)).replace(/\s*[.:]$/, '') : null;
    const value = clean(textOf(draft.value));
    if (draft.kind === 'heading') {
      anchor = `heading:${keyOf(value)}`;
      nth = 0;
      return item('heading', anchor, null, value, null, null);
    }
    if (draft.cells && label !== null) return { ...item('entry', shared.has(keyOf(label)) ? `label:${keyOf(label)}` : `entries:${keyOf(draft.heading ?? '')}`, label, value, draft.heading, null), parts: draft.cells.map((cell) => ({ label: textOf(cell.column), value: textOf(cell.words) })) };
    if ((draft.kind === 'value' || (draft.heading === null && shared.has(keyOf(label ?? '')) && !/\.$/.test(textOf(draft.label)))) && label !== null) {
      anchor = `label:${keyOf(label)}`;
      nth = 0;
      return item('value', anchor, label, value, draft.heading, value === '' ? 'no value' : draft.unsure ? 'the row has other values than labels' : null);
    }
    // A name of its own with a short value among the stat lines ("Thick coat -d2") is what stands in that place in every statblock.
    if (draft.kind === 'entry' && label !== null && draft.heading === null && draft.value.length <= 4 && !/[.:]$/.test(textOf(draft.label))) return item('entry', `text:${anchor}:${nth++}`, label, value, null, null);
    if (draft.kind === 'entry' && label !== null) return item('entry', `entries:${keyOf(draft.heading ?? '')}`, label, value, draft.heading, null);
    return item('text', `text:${anchor}:${nth++}`, null, value, draft.heading, null);
  });
}

function withParts(blocks: readonly (readonly SchemaItem[])[]): SchemaBlock[] {
  const values = new Map<string, string[]>();
  for (const own of blocks) for (const each of own) if (each.kind === 'value' || each.kind === 'text') values.set(each.property, [...(values.get(each.property) ?? []), each.value]);
  const shapes = new Map<string, PropertyShape>([...values].map(([property, own]) => [property, shapeOf(own)]));
  return blocks.map((own) => ({ items: own.map((each) => {
    if (each.parts.length > 0) return each;
    const shape = shapes.get(each.property);
    if (!shape && each.kind === 'entry' && each.value.length <= 60) return { ...each, parts: valueParts(each.value, shapeOf([each.value])) };
    // "d4 guards": how many, then who.
    const counted = each.kind === 'name' ? /^(\d*d?\d+)\s+(\p{L}.*)$/u.exec(each.value) : null;
    if (counted?.[1] && counted[2]) return { ...each, parts: [{ label: null, value: counted[1] }, { label: null, value: counted[2] }] };
    return shape ? { ...each, parts: valueParts(each.value, shape), doubt: each.doubt ?? (shape.odd(each.value) ? 'unlike its siblings' : null) } : each;
  }) }));
}

