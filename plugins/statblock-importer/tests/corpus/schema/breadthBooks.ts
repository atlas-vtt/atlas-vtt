import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { TokenRole } from '../../../src/bookSchema/schemaTypes';
import type { BoxPart } from '../../../src/textReader/teach/boxes/boxTypes';
import type { Cache, ScoredBook, Target } from './keptBooks';
import type { Atom } from './truthAtoms';

/** The books with a template-free truth: what the page prints, item by item (`atlas-sealed-truth`), kept by `breadthDump`. */

interface Item {
  readonly kind: 'tagline' | 'pair' | 'score' | 'heading' | 'entry' | 'text';
  readonly label?: string;
  readonly value: string;
  readonly accept?: readonly string[];
  readonly acceptLabel?: readonly string[];
  readonly doubtful?: string;
  readonly labelNotInLayer?: boolean;
  readonly brief?: Atom['brief'];
}
interface Vital { readonly value: string; readonly accept?: readonly string[] }
interface Statblock {
  readonly id: string;
  readonly names: readonly string[];
  readonly frames: readonly BoxPart[];
  readonly extras?: readonly BoxPart[];
  readonly optional?: string | null;
  readonly items: readonly Item[];
  readonly vitals?: Readonly<Record<string, Vital | null>>;
}

const VITALS: Readonly<Record<string, TokenRole>> = { hp: 'hit-points', defense: 'armour', initiative: 'initiative' };

function atomOf(item: Item, at: number): Atom {
  const printed = [item.label ?? '', ...(item.acceptLabel ?? [])];
  const labels = [...printed.map((label) => label || null), ...(item.labelNotInLayer ? [null] : [])];
  const facts = { key: `${at} ${item.label || item.kind}`.replace(/\./g, ''), values: [item.value, ...(item.accept ?? [])].filter(Boolean), brief: item.brief, doubtful: item.doubtful !== undefined };
  if (item.kind === 'entry') return { ...facts, kind: 'entry', own: item.label ?? '', labels: undefined };
  return { ...facts, kind: 'value', own: null, labels };
}

function targetOf(statblock: Statblock, pageBase: number): Target {
  const paged = (parts: readonly BoxPart[]): BoxPart[] => parts.map(({ page, rect }) => ({ page: page - pageBase, rect }));
  // Headings are judged with the values under them, not as values.
  const items = statblock.items.flatMap((item, at) => (item.kind === 'heading' || (item.value === '' && !item.brief) ? [] : [[[atomOf(item, at)]]]));
  const name: Atom = { key: 'name', kind: 'name', values: statblock.names, own: null, labels: undefined };
  const tokens = Object.fromEntries(Object.entries(statblock.vitals ?? {}).flatMap(([key, vital]) => (VITALS[key] && vital ? [[VITALS[key], [vital.value, ...(vital.accept ?? [])]]] : [])));
  return { id: statblock.id, parts: paged(statblock.frames), extras: paged(statblock.extras ?? []), atoms: [[[name]], ...items], tokens };
}

/** `name` as `folder/book`, under `ATLAS_BREADTH_ROOT`; its cache under `ATLAS_BREADTH_CACHE`. */
export function breadthBook(name: string): ScoredBook {
  const [folder = '', book = ''] = name.split('/');
  const truth = JSON.parse(readFileSync(path.join(process.env.ATLAS_BREADTH_ROOT ?? '', folder, 'truth', `${book}.json`), 'utf8')) as { pageBase: number; statblocks: Statblock[] };
  const cache = JSON.parse(readFileSync(path.join(process.env.ATLAS_BREADTH_CACHE ?? '', `${book}.json`), 'utf8')) as Pick<Cache, 'lines' | 'glyphs' | 'raw'>;
  return { hash: book, lines: cache.lines, glyphs: (page, span) => cache.glyphs[page]?.[span] ?? null, raw: cache.raw, targets: truth.statblocks.filter((each) => !each.optional).map((each) => targetOf(each, truth.pageBase)) };
}
