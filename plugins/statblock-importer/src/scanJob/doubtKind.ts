import { shippedTemplate } from './shippedTemplates';
import type { AbilityTag, ScanDetailFlag, ScanPlainFlag } from '../scan/scanTypes';
import { scoreName } from './builtInScores';
import { FIVE_E_TEMPLATE_ID } from './fiveEValues';

/**
 * A Doubt: a value a Statblock reader is not sure of, shown on that value until the user accepts or
 * changes it. Its kinds are one closed table, each with its stored form and the values it is about;
 * their words are `doubt.ts`'s. Drafts and readings keep a doubt as its stored form (`flag`), and a
 * draft's accepted doubts name it so; a stored form of no kind this version knows reads as `other`.
 * Pure, and free of the window's words, so the PDF worker makes Doubts too.
 */

/** A doubt that stands alone: the scan reader's, a box drawn by hand, a box that could not be read, a box with no text in it, a box that may hold two statblocks, one that may end too soon, a page that is a picture and was recognised. */
export type PlainKind = ScanPlainFlag | 'added-by-hand' | 'box-unread' | 'box-not-read' | 'box-of-two' | 'box-short' | 'page-pictured';
/** A doubt with a detail after its colon; the text reader's name the field they are about. */
export type DetailKind = ScanDetailFlag | 'field-check' | 'field-misfit' | PrintKind;
/** The doubts of a Book read by its own print, each about the value its detail names by path: `token-…` about a number a token takes, left open. */
export type PrintKind = 'print-letters' | 'print-number' | 'print-cut' | 'print-mixed' | 'print-unlike' | 'print-name' | 'print-empty' | 'print-drawn' | 'print-check' | 'token-twice' | 'token-none' | 'token-sign' | 'token-unsure';
export type AbilityKind = 'ability-doubtful' | 'ability-ambiguous';

export type DoubtKind = PlainKind | DetailKind | AbilityKind | 'other';

export interface Doubt {
  readonly kind: DoubtKind;
  /** What its words name: a field's key, a section, a score's short label, a value, a line; empty for a kind without one. */
  readonly detail: string;
  /** The doubt as drafts and readings keep it. */
  readonly flag: string;
  /** The values it is about by path (`hp`, `stats.5`, `saves.charisma`), the one it shows on first; none where it concerns the whole statblock. */
  readonly paths: readonly string[];
}

const SCORES = shippedTemplate(FIVE_E_TEMPLATE_ID)?.template.fields.find((field) => field.key === 'stats');

const ARMOR = ['ac'];
const HIT_POINTS = ['hp', 'hit_dice'];
const CHALLENGE = ['cr'];
const NAME = ['name'];
const NONE: readonly string[] = [];

const PLAIN: Readonly<Record<PlainKind, readonly string[]>> = {
  'ac-from-layer': ARMOR,
  'ac-unread': ARMOR,
  'ac-doubtful': ARMOR,
  'no-ac': ARMOR,
  'initiative-unchecked': ['initiative'],
  'hp-unchecked': HIT_POINTS,
  'no-hp': HIT_POINTS,
  'no-speed': ['speed'],
  'no-cr': CHALLENGE,
  'cr-unread': CHALLENGE,
  'cr-xp-differ': CHALLENGE,
  'pb-differs': CHALLENGE,
  'no-name': NAME,
  'name-unverified': NAME,
  'no-meta': ['size', 'type', 'subtype', 'alignment'],
  // The entries under a heading that could not be read: no one list is in doubt more than another.
  'heading-unresolved': NONE,
  'added-by-hand': NONE,
  'box-unread': NONE,
  'box-not-read': NONE,
  'box-of-two': NONE,
  'box-short': NONE,
  'page-pictured': NONE,
};

const DETAILED: Readonly<Record<DetailKind, (detail: string) => readonly string[]>> = {
  'ac-differs': () => ARMOR,
  'heading-inferred': (section) => [section],
  stray: () => NONE,
  'table-rows': () => ['stats', 'saves'],
  'field-check': (key) => [key],
  'field-misfit': (key) => [key],
  'print-letters': (path) => [path],
  'print-number': (path) => [path],
  'print-cut': (path) => [path],
  'print-mixed': (path) => [path],
  'print-unlike': (path) => [path],
  'print-name': (path) => [path],
  'print-empty': (path) => [path],
  'print-drawn': (path) => [path],
  'print-check': (path) => [path],
  'token-twice': (key) => [key],
  'token-none': (key) => [key],
  'token-sign': (key) => [key],
  'token-unsure': (key) => [key],
};

/** Each score doubt's stored suffix. */
const ABILITY: Readonly<Record<AbilityKind, string>> = {
  'ability-doubtful': 'doubtful',
  'ability-ambiguous': 'ambiguous',
};

/** A score's cell of the table and its save. */
function abilityPaths(tag: string): readonly string[] | null {
  const index = SCORES?.slots?.findIndex((slot) => slot.toUpperCase() === tag) ?? -1;
  const key = SCORES?.slotKeys?.[index];
  return index >= 0 && key ? [`stats.${index}`, `saves.${key}`] : null;
}

const has = <K extends string>(table: Readonly<Record<K, unknown>>, key: string): key is K => Object.prototype.hasOwnProperty.call(table, key);

/** A doubt of a kind that stands alone. */
export function plainDoubt(kind: PlainKind): Doubt {
  return { kind, detail: '', flag: kind, paths: PLAIN[kind] };
}

/** A doubt of a kind with a detail; an empty detail makes it a doubt this version cannot say. */
export function detailDoubt(kind: DetailKind, detail: string): Doubt {
  return parseDoubt(`${kind}:${detail}`);
}

/** A score's doubt by its short label. */
export function abilityDoubt(kind: AbilityKind, tag: AbilityTag): Doubt {
  return parseDoubt(`${tag}:${ABILITY[kind]}`);
}

/** A doubt as drafts and readings keep it, read back. */
export function parseDoubt(flag: string): Doubt {
  if (has(PLAIN, flag)) return plainDoubt(flag);
  const colon = flag.indexOf(':');
  const head = colon < 0 ? flag : flag.slice(0, colon);
  const detail = colon < 0 ? '' : flag.slice(colon + 1).trim();
  if (detail && has(DETAILED, head)) return { kind: head, detail, flag, paths: DETAILED[head](detail) };
  const ability = (Object.keys(ABILITY) as AbilityKind[]).find((kind) => ABILITY[kind] === detail);
  const paths = ability && scoreName(head) ? abilityPaths(head) : null;
  if (ability && paths) return { kind: ability, detail: head, flag, paths };
  return { kind: 'other', detail: '', flag, paths: NONE };
}

/** Doubts as a file keeps them, read back; `null` where they are not a list of stored forms. */
export function parseDoubts(value: unknown): Doubt[] | null {
  return Array.isArray(value) && value.every((flag): flag is string => typeof flag === 'string') ? value.map(parseDoubt) : null;
}

/** Statblocks as their file keeps them: each doubt by its stored form, under `flags`. */
export function storedStatblocks<T extends { readonly doubts: readonly Doubt[] }>(statblocks: readonly T[]): (Omit<T, 'doubts'> & { readonly flags: readonly string[] })[] {
  return statblocks.map(({ doubts, ...rest }) => ({ ...rest, flags: doubts.map((doubt) => doubt.flag) }));
}
