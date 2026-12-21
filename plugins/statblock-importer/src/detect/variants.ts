import { SIBLING_PAGES, SIGNATURE_JACCARD, STATBLOCK_SHARE } from '../rules/thresholds';
import type { RecordShape } from './detectTypes';
import { ARMOUR_WORDS, hasAny, HIT_POINT_WORDS, MEANING_WORDS, RATING_WORDS } from './meaningWords';

/**
 * Variants and the statblock-or-not rule (spikes-reading §2, rule 8). Records of one start look are
 * grouped by their label signatures (single linkage, Jaccard ≥ `SIGNATURE_JACCARD`). A variant is
 * statblocks when half its records name hit points, or armour and a rating (tables: hit points and
 * armour). A variant of the same start look near a statblock variant, with three labels and a
 * meaning word, is statblocks too (a second kind of statblock in the same look). A record of a statblock variant that
 * names neither hit points, armour nor a rating is a look-alike.
 */

const MIN_SIBLING_LABELS = 3;

export interface Candidate {
  readonly shape: RecordShape;
  readonly look: string;
  readonly page: number;
  readonly signature: ReadonlySet<string>;
}

export interface VariantGroup {
  readonly shape: RecordShape;
  readonly look: string;
  /** Indices into the candidates. */
  readonly members: readonly number[];
  /** Labels in at least half the members. */
  readonly signature: readonly string[];
  readonly statblock: boolean;
  readonly sibling: boolean;
  readonly reasons: readonly string[];
}

/** A look without its size bucket and fingerprint: family and colour (a subset may lack the fingerprint's glyphs). */
export function withoutSize(look: string): string {
  const parts = look.split('|');
  return `${(parts[0] ?? '').split('~')[0] ?? ''}|${parts[2] ?? ''}`;
}

function jaccard(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const key of a) if (b.has(key)) shared++;
  return shared / (a.size + b.size - shared);
}

/** `shared`: the labels the record's kind shares, read also by their first word (`hasAny`). */
export function namesStats(signature: ReadonlySet<string>, shape: RecordShape, shared?: ReadonlySet<string>): boolean {
  if (shape === 'table-row') return hasAny(signature, HIT_POINT_WORDS, shared) && hasAny(signature, ARMOUR_WORDS, shared);
  return hasAny(signature, HIT_POINT_WORDS, shared) || (hasAny(signature, ARMOUR_WORDS, shared) && hasAny(signature, RATING_WORDS, shared));
}

/** Names hit points, armour or a rating at all: else a look-alike of a statblock variant. */
export function namesAnyStat(signature: ReadonlySet<string>, shared?: ReadonlySet<string>): boolean {
  return hasAny(signature, HIT_POINT_WORDS, shared) || hasAny(signature, ARMOUR_WORDS, shared) || hasAny(signature, RATING_WORDS, shared);
}

function linked(candidates: readonly Candidate[], members: readonly number[]): number[][] {
  const parent = members.map((_, index) => index);
  const find = (index: number): number => {
    let at = index;
    while (parent[at] !== at) at = parent[at] ?? at;
    return at;
  };
  for (let a = 0; a < members.length; a++) {
    for (let b = a + 1; b < members.length; b++) {
      const left = candidates[members[a] ?? 0];
      const right = candidates[members[b] ?? 0];
      if (left && right && jaccard(left.signature, right.signature) >= SIGNATURE_JACCARD) parent[find(a)] = find(b);
    }
  }
  const groups = new Map<number, number[]>();
  members.forEach((member, index) => groups.set(find(index), [...(groups.get(find(index)) ?? []), member]));
  return [...groups.values()];
}

export function groupVariants(candidates: readonly Candidate[]): VariantGroup[] {
  const byLook = new Map<string, number[]>();
  candidates.forEach((candidate, index) => {
    // Names shrunk to fit their line (a book may set long names smaller) are one start style.
    const key = `${candidate.shape}|${candidate.shape === 'block' ? withoutSize(candidate.look) : 'table'}`;
    byLook.set(key, [...(byLook.get(key) ?? []), index]);
  });
  const groups: { shape: RecordShape; look: string; members: number[]; signature: string[]; statblock: boolean; sibling: boolean; reasons: string[] }[] = [];
  for (const members of byLook.values()) {
    for (const part of linked(candidates, members)) {
      const first = candidates[part[0] ?? 0];
      if (!first) continue;
      const counts = new Map<string, number>();
      for (const member of part) for (const key of candidates[member]?.signature ?? []) counts.set(key, (counts.get(key) ?? 0) + 1);
      const signature = [...counts].filter(([, count]) => count >= 0.5 * part.length).map(([key]) => key).sort();
      const shared = new Set(signature);
      const stats = part.filter((member) => {
        const candidate = candidates[member];
        return candidate ? namesStats(candidate.signature, candidate.shape, shared) : false;
      }).length;
      const statblock = stats >= STATBLOCK_SHARE * part.length;
      const reasons = [statblock
        ? `${stats} of ${part.length} name hit points, or armour and a rating.`
        : `Only ${stats} of ${part.length} name hit points, or armour and a rating.`];
      groups.push({ shape: first.shape, look: first.look, members: part, signature, statblock, sibling: false, reasons });
    }
  }
  const statPages = new Map<string, number[]>();
  for (const group of groups) {
    if (!group.statblock || group.shape !== 'block') continue;
    statPages.set(group.look, [...(statPages.get(group.look) ?? []), ...group.members.map((member) => candidates[member]?.page ?? -1)]);
  }
  for (const group of groups) {
    const pages = statPages.get(group.look);
    if (group.statblock || group.shape !== 'block' || !pages) continue;
    const near = group.members.some((member) => pages.some((page) => Math.abs(page - (candidates[member]?.page ?? -99)) <= SIBLING_PAGES));
    if (near && group.signature.length >= MIN_SIBLING_LABELS && group.signature.some((key) => MEANING_WORDS.has(key))) {
      group.statblock = true;
      group.sibling = true;
      group.reasons.push('Set like the statblocks beside it, with labels of its own.');
    }
  }
  return groups;
}
