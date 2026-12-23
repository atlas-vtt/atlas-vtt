import { unionAll } from '../geometry/rect';
import { LABEL_MIN_COUNT, LONE_STAT_LINE_LABELS } from '../rules/thresholds';
import type { BookLabels, BookLine, Detection, StatRecord, Variant } from './detectTypes';
import { bookSide, labelLooks } from './labelStyles';
import { nameLike } from './nameLines';
import { findStarts, type RecordStart } from './recordStarts';
import { recordBody } from './recordBounds';
import { withoutPrintedHeads } from './printedHeads';
import { nameOf, recordKeys, strippableParentheticals } from './recordNames';
import { startStyles, windowsOf } from './startStyles';
import { recurringLabels, splitAtNames, statClusters, type LineLabels } from './statLines';
import { findTables, tableRowOf, type FoundTable } from './tableRows';
import { groupVariants, namesAnyStat, type Candidate } from './variants';
import { scoreRecord } from './detectionScore';
import { groupHeads } from './groups';
import { hitPointLine, unusualHitPoints } from './hitPointLines';

/**
 * Detection before any template is known (§6.3 as replaced by spikes-reading §2): recurring labels,
 * stat clusters, start styles by vote, record starts, table rows, variants and the statblock rule.
 * Pure: the same lines always give the same records.
 */

/** A short document's labels recur less: with fewer records than this, labels need only two occurrences. */
const FEW_RECORDS = 6;

interface Draft {
  readonly candidate: Candidate;
  readonly start?: RecordStart;
  readonly table?: { readonly table: FoundTable; readonly row: number };
  readonly body: readonly number[];
  /**
   * The labels of its own lines, which must name hit points, armour or a rating: a heading over the
   * next statblock ("Cleric" over "Level 1 Cleric (Acolyte)") borrows that statblock's labels
   * through their shared cluster. Null for a table row, whose header names them.
   */
  readonly own: ReadonlySet<string> | null;
  /** The most labels one of its lines holds. */
  readonly widest: number;
}

type StartFacts = Detection['starts'];

function blockDrafts(lines: readonly BookLine[], labels: LineLabels, tables: readonly FoundTable[]): { drafts: Draft[]; reasons: string[]; starts: StartFacts } {
  const inTable = new Set(tables.flatMap((table) => [table.header, ...table.rows].flatMap((row) => row.lines)));
  const isName = (line: BookLine): boolean => nameLike(lines, line, labels.labels[line.index] ?? []);
  const clusters = splitAtNames(lines, statClusters(lines, labels.labels, inTable), labels.labels, isName).filter((cluster) => cluster.labels.size >= 2);
  const inCluster = new Set(clusters.flatMap((cluster) => cluster.lines));
  const clusterPages = new Set(clusters.flatMap((cluster) => cluster.lines.map((index) => lines[index]?.page ?? -1)));
  const nameCounts = new Map<string, number>();
  for (const line of lines) if (clusterPages.has(line.page) && isName(line)) nameCounts.set(line.look, (nameCounts.get(line.look) ?? 0) + 1);
  const styles = startStyles(lines, windowsOf(lines, clusters, inCluster, isName), nameCounts);
  const starts = withoutPrintedHeads(lines, findStarts(lines, clusters, styles, labels.labels, inCluster, isName), labels.labels, isName);
  const drafts = starts.map((start, index): Draft => {
    const next = starts[index + 1]?.line ?? lines.length;
    const body = recordBody(lines, start.nameLines, next, isName).lines;
    const signature = new Set(start.labels);
    for (const at of body) for (const key of labels.labels[at] ?? []) signature.add(key);
    const first = lines[start.line];
    const own = new Set([...start.nameLines, ...body].flatMap((at) => labels.labels[at] ?? []));
    const widest = Math.max(0, ...[...start.nameLines, ...body].map((at) => (labels.labels[at] ?? []).length));
    return { candidate: { shape: 'block', look: first?.look ?? '', page: first?.page ?? 0, signature }, start, body, own, widest };
  });
  return { drafts, reasons: [...styles.reasons], starts: { votes: styles.votes, ranked: styles.ranked, promoted: [...styles.promoted] } };
}

function tableDrafts(tables: readonly FoundTable[]): Draft[] {
  return tables.flatMap((table) => table.rows.map((row, index): Draft => ({
    candidate: { shape: 'table-row', look: 'table', page: row.page, signature: new Set(table.labels) },
    table: { table, row: index },
    body: [],
    own: null,
    widest: table.labels.length,
  })));
}

function detectOnce(lines: readonly BookLine[], minCount: number): { drafts: Draft[]; labels: LineLabels; reasons: string[]; starts: StartFacts } {
  const labels = recurringLabels(lines, minCount);
  const tables = findTables(lines, new Set([...labels.lead, ...labels.beside]));
  const blocks = blockDrafts(lines, labels, tables);
  return { drafts: [...blocks.drafts, ...tableDrafts(tables)], labels, reasons: blocks.reasons, starts: blocks.starts };
}

export function detectRecords(lines: readonly BookLine[]): Detection {
  let run = detectOnce(lines, LABEL_MIN_COUNT);
  if (run.drafts.length < FEW_RECORDS) {
    const retry = detectOnce(lines, 2);
    if (retry.drafts.length > run.drafts.length) run = retry;
  }
  const { drafts, labels } = run;
  const groups = groupVariants(drafts.map((draft) => draft.candidate));
  const variantOf = new Map<number, number>();
  groups.forEach((group, index) => group.members.forEach((member) => variantOf.set(member, index)));
  const startLooks = new Set(drafts.map((draft) => draft.candidate.look));
  const nameLineSet = new Set(drafts.flatMap((draft) => draft.start?.nameLines ?? []));
  const strippable = strippableParentheticals(lines, startLooks, nameLineSet);
  const heads = groupHeads(lines, drafts.flatMap((draft) => (draft.start ? [draft.start] : [])), labels.labels);
  const variants: Variant[] = groups.map((group, index) => ({
    id: `v${index + 1}`,
    shape: group.shape,
    start: group.look,
    signature: group.signature,
    records: group.members.length,
    statblock: group.statblock,
    reasons: group.reasons,
  }));
  const unusual = unusualMembers(drafts, groups, labels);
  const built = drafts.map((draft, index) => {
    const group = groups[variantOf.get(index) ?? 0];
    const variant = variants[variantOf.get(index) ?? 0];
    const stats = draft.own === null || namesAnyStat(draft.own, new Set(group?.signature));
    const keep = Boolean(group?.statblock) && stats && !unusual.has(index) && ((group?.members.length ?? 0) > 1 || draft.widest >= LONE_STAT_LINE_LABELS);
    return { record: toRecord(lines, draft, variant?.id ?? 'v0', strippable, heads, group?.signature ?? []), keep };
  });
  const keys = recordKeys(built.map((entry) => entry.record));
  const records = built.map((entry, index) => ({ ...entry.record, key: keys[index] ?? entry.record.key }));
  return {
    records: records.filter((_, index) => built[index]?.keep),
    others: records.filter((_, index) => !built[index]?.keep),
    variants,
    labels: bookLabels(lines, labels, records),
    starts: run.starts,
  };
}

/** Drafts of statblock kinds that name hit points unlike their kind's records nearly always do (`hitPointLines.ts`). */
function unusualMembers(drafts: readonly Draft[], groups: ReturnType<typeof groupVariants>, labels: LineLabels): Set<number> {
  const out = new Set<number>();
  for (const group of groups) {
    if (!group.statblock || group.shape !== 'block') continue;
    const signature = new Set(group.signature);
    const lines = group.members.map((member) => {
      const draft = drafts[member];
      const own = draft ? [...(draft.start?.nameLines ?? []), ...draft.body] : [];
      return hitPointLine(own.map((at) => labels.labels[at] ?? []), signature);
    });
    for (const index of unusualHitPoints(lines, group.signature)) out.add(group.members[index] ?? -1);
  }
  return out;
}

function toRecord(
  lines: readonly BookLine[],
  draft: Draft,
  variant: string,
  strippable: ReadonlySet<string>,
  heads: ReadonlyMap<number, string>,
  signature: readonly string[],
): StatRecord {
  if (draft.table) {
    const row = draft.table.table.rows[draft.table.row];
    const cells = row?.cells ?? [];
    const firstLine = lines[row?.lines[0] ?? 0];
    const name = cells[0]?.text ?? '';
    const bbox = unionAll((row?.lines ?? []).map((index) => lines[index]?.bbox ?? [0, 0, 0, 0])) ?? [0, 0, 0, 0];
    return {
      id: cells[0]?.spans[0] ?? firstLine?.spans[0]?.id ?? 'p0:s0',
      key: '', name, nameSpan: cells[0]?.spans[0] ?? 'p0:s0', pages: [row?.page ?? 0],
      anchor: { page: row?.page ?? 0, bbox }, variant, shape: 'table-row',
      nameLines: firstLine ? [firstLine.index] : [], lines: [],
      row: tableRowOf(draft.table.table, row ?? draft.table.table.header),
      ...(draft.table.table.title ? { group: draft.table.table.title } : {}),
      detection: { score: 0.9, reasons: [`A row of a table whose header names ${draft.table.table.labels.slice(0, 4).join(', ')}.`] },
    };
  }
  const start = draft.start;
  const nameLines = start?.nameLines ?? [];
  const parts = nameOf(lines, nameLines, strippable);
  const first = lines[nameLines[0] ?? 0];
  const all = [...nameLines, ...draft.body];
  const pages = [...new Set(all.map((index) => lines[index]?.page ?? 0))].sort((a, b) => a - b);
  const frame = unionAll(all.filter((index) => lines[index]?.page === first?.page).map((index) => lines[index]?.bbox ?? [0, 0, 0, 0]));
  const group = heads.get(start?.line ?? -1);
  return {
    id: parts.span, key: '', name: parts.name, nameSpan: parts.span, pages,
    anchor: { page: first?.page ?? 0, bbox: unionAll(nameLines.map((index) => lines[index]?.bbox ?? [0, 0, 0, 0])) ?? [0, 0, 0, 0] },
    ...(frame ? { frame } : {}),
    ...(group ? { group } : {}),
    variant, shape: 'block', nameLines, lines: draft.body,
    detection: scoreRecord(lines, draft.body, first?.container !== null && first?.container !== undefined, draft.candidate.signature, signature, start?.pass ?? 2),
  };
}

function bookLabels(lines: readonly BookLine[], labels: LineLabels, records: readonly StatRecord[]): BookLabels {
  return {
    lead: [...labels.lead].sort(),
    beside: [...labels.beside].filter((word) => !labels.lead.has(word)).sort(),
    side: bookSide(lines, records, labels.beside),
    styles: labelLooks(lines, records, labels.lead),
  };
}
