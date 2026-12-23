import type { ReadingRules } from '../align/readingTypes';
import type { BookLine, Detection, RecordShape, StatRecord } from '../../detect/detectTypes';
import { readVariant } from '../align/variantContext';
import { faceOf, type StyleTraits } from '../../normalise/styleTable';

/**
 * What a profile is recognised by (plan §6.1): the faces the book is set in, the labels it prints
 * and, per kind of statblock, its start look, signature and the order of its labels. Never hashes
 * or watermarks. Before detection only the faces are known (`factsFromStyles`); after it the rest
 * (`factsFromDetection`).
 */

export interface VariantFacts {
  readonly id: string;
  readonly shape: RecordShape;
  readonly start: string;
  readonly signature: readonly string[];
  readonly records: number;
  readonly statblock: boolean;
  /** The variant's labels in book order (by their mean place among a record's labels). */
  readonly order: readonly string[];
  /** In how many records each label appears. */
  readonly counts: ReadonlyMap<string, number>;
  /** Characters of the variant's records set in each face. */
  readonly faces: ReadonlyMap<string, number>;
}

export interface BookFacts {
  /** Faces (`family~advance`) and families of the book's text. */
  readonly faces: ReadonlySet<string>;
  /** Normalised labels the book prints; empty before detection. */
  readonly labels: ReadonlySet<string>;
  readonly variants: readonly VariantFacts[];
  readonly stage: 'fonts' | 'full';
}

/** The family of a face or look: the part before the advance fingerprint and the size. */
export function familyOf(face: string): string {
  return (face.split('|')[0] ?? '').split('~')[0] ?? '';
}

/** The face of a look (`family~advance|size|colour`) or tone (`family|colour|weight`). */
export function faceOfLook(look: string): string {
  return look.split('|')[0] ?? '';
}

function addFace(faces: Set<string>, face: string): void {
  if (!face) return;
  faces.add(face);
  faces.add(familyOf(face));
}

/** Faces from the book's style table (the pages' summaries), before any page is laid out. */
export function factsFromStyles(styles: Iterable<Pick<StyleTraits, 'family' | 'advance'>>): BookFacts {
  const faces = new Set<string>();
  for (const style of styles) addFace(faces, faceOf(style));
  return { faces, labels: new Set(), variants: [], stage: 'fonts' };
}

function orderOf(readings: ReturnType<typeof readVariant>['readings']): { order: string[]; counts: Map<string, number> } {
  const places = new Map<string, { sum: number; count: number }>();
  const counts = new Map<string, number>();
  for (const reading of readings) {
    const pairs = reading.pairs.filter((pair) => pair.label !== '_rest');
    const seen = new Set<string>();
    pairs.forEach((pair, index) => {
      if (seen.has(pair.label)) return;
      seen.add(pair.label);
      const place = places.get(pair.label) ?? { sum: 0, count: 0 };
      place.sum += pairs.length > 1 ? index / (pairs.length - 1) : 0;
      place.count++;
      places.set(pair.label, place);
      counts.set(pair.label, (counts.get(pair.label) ?? 0) + 1);
    });
  }
  const order = [...places].sort((a, b) => a[1].sum / a[1].count - b[1].sum / b[1].count || a[0].localeCompare(b[0])).map(([label]) => label);
  return { order, counts };
}

function facesOf(lines: readonly BookLine[], records: readonly StatRecord[]): Map<string, number> {
  const faces = new Map<string, number>();
  for (const record of records) {
    for (const index of [...record.nameLines, ...record.lines]) {
      for (const span of lines[index]?.spans ?? []) if (!span.symbol && span.face) faces.set(span.face, (faces.get(span.face) ?? 0) + span.text.length);
    }
  }
  return faces;
}

/** How records are read without a template: by the labels and inks detection found. */
export function plainRules(detection: Detection): ReadingRules {
  return {
    labels: new Set(detection.labels.lead),
    beside: new Set(detection.labels.beside),
    side: detection.labels.side,
    labelInks: new Set(detection.labels.styles),
    entryLook: null,
    scoreLabels: new Set(),
  };
}

/** Faces, labels and variants of a book after detection; each variant's records are read once without a template. */
export function factsFromDetection(lines: readonly BookLine[], detection: Detection): BookFacts {
  const faces = new Set<string>();
  for (const line of lines) for (const span of line.spans) if (!span.symbol) addFace(faces, span.face);
  const rules = plainRules(detection);
  const labels = new Set<string>([...detection.labels.lead, ...detection.labels.beside]);
  const variants = detection.variants.map((variant): VariantFacts => {
    const records = detection.records.filter((record) => record.variant === variant.id);
    const { order, counts } = orderOf(readVariant(lines, records, rules).readings);
    for (const label of variant.signature) labels.add(label);
    return { id: variant.id, shape: variant.shape, start: variant.start, signature: variant.signature, records: variant.records, statblock: variant.statblock, order, counts, faces: facesOf(lines, records) };
  });
  return { faces, labels, variants, stage: 'full' };
}
