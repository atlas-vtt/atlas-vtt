import { norm } from '../../../detect/textNorm';
import type { SpanId } from '../../../pipeline/analysisTypes';
import type { EntryRead, FreeText, LabelPair, RecordReading, SlotLine } from '../../align/readingTypes';
import type { Selection } from './draggedWords';
import { cutAt, type CutAt } from './fixPatterns';

/**
 * The part of a record's reading that holds given spans: a label pair, a slot line, an entry or free
 * text, as the mapping's rules see a record. Several pieces can share a span (a stat line printed in
 * one run holds three label pairs). Where the selection's line is known, the pair whose label stands
 * last before the selection's start on it is taken; else, where pieces hold the spans alike, the one
 * whose text is the selected text, else holds it. Pure.
 */

export type Piece =
  | { readonly kind: 'pair'; readonly pair: LabelPair }
  | { readonly kind: 'slot'; readonly slot: SlotLine }
  | { readonly kind: 'entry'; readonly entry: EntryRead }
  | { readonly kind: 'free'; readonly free: FreeText };

function piecesOf(reading: RecordReading): Piece[] {
  return [
    ...reading.pairs.map((pair): Piece => ({ kind: 'pair', pair })),
    ...reading.slots.map((slot): Piece => ({ kind: 'slot', slot })),
    ...reading.entries.map((entry): Piece => ({ kind: 'entry', entry })),
    ...reading.free.map((free): Piece => ({ kind: 'free', free })),
  ];
}

export function spansOf(piece: Piece): readonly SpanId[] {
  if (piece.kind === 'pair') return piece.pair.spans;
  if (piece.kind === 'slot') return piece.slot.spans;
  return piece.kind === 'entry' ? piece.entry.spans : piece.free.spans;
}

export function textOf(piece: Piece): string {
  if (piece.kind === 'pair') return piece.pair.value;
  if (piece.kind === 'slot') return piece.slot.text;
  return piece.kind === 'entry' ? `${piece.entry.name} ${piece.entry.desc}` : piece.free.text;
}

/**
 * Where `text`, the value of dragged words (the words without a bracket around them), starts in the text of the pair or slot line
 * they stand in (`CutAt`), from where they start on their line; `null` where they run over several lines, or the piece's
 * text does not stand once in its line's text.
 */
export function placeIn(piece: Piece, selection: Pick<Selection, 'head' | 'rows' | 'text'>, text: string): CutAt | null {
  if (selection.rows.length !== 1 || (piece.kind !== 'pair' && piece.kind !== 'slot')) return null;
  const [line, own, inWords] = [norm(selection.head.text), norm(textOf(piece)), norm(selection.text).indexOf(norm(text))];
  const start = line.indexOf(own);
  if (own === '' || start < 0 || line.indexOf(own, start + 1) >= 0 || inWords < 0) return null;
  const at = cutAt(selection.head.text, selection.head.offset) - start + inWords;
  return at >= 0 && at < own.length ? at : null;
}

const squeezed = (text: string): string => norm(text).replace(/\s+/g, '').toLowerCase();

/** Where the labels of `pairs` stand in a line's text, in their order: `-1` for one not found there. */
function labelPlaces(line: string, pairs: readonly LabelPair[]): number[] {
  const lower = line.toLowerCase();
  let from = 0;
  return pairs.map((pair) => {
    const at = lower.indexOf(pair.printed.toLowerCase(), from);
    if (at >= 0) from = at + pair.printed.length;
    return at;
  });
}

/** Of pairs sharing the selection's spans, the one whose label stands last before its start on its line. */
function pairOnLine(reading: RecordReading, spans: ReadonlySet<SpanId>, head: { readonly text: string; readonly offset: number }): Piece | null {
  const sharing = reading.pairs.filter((pair) => pair.spans.some((span) => spans.has(span)));
  if (sharing.length < 2) return null;
  const places = labelPlaces(head.text, sharing);
  let best: LabelPair | null = null;
  sharing.forEach((pair, index) => {
    const at = places[index] ?? -1;
    if (at >= 0 && at <= head.offset) best = pair;
  });
  return best ? { kind: 'pair', pair: best } : null;
}

/** The piece holding most of `spans`, ties to the one whose text `text` is or is in; `null` where none holds any. */
export function pieceAt(reading: RecordReading, spans: readonly SpanId[], text = '', head?: { readonly text: string; readonly offset: number }): Piece | null {
  const onLine = head ? pairOnLine(reading, new Set(spans), head) : null;
  if (onLine) return onLine;
  const wanted = new Set(spans);
  const selected = squeezed(text);
  let best: Piece | null = null;
  let most = 0;
  for (const piece of piecesOf(reading)) {
    const shared = spansOf(piece).filter((span) => wanted.has(span)).length;
    if (shared === 0) continue;
    const own = squeezed(textOf(piece));
    const score = shared + (selected && own === selected ? 0.5 : selected && own.includes(selected) ? 0.25 : 0);
    if (score > most) {
      best = piece;
      most = score;
    }
  }
  return best;
}
