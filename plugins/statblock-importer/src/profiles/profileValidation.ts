import { FIELD_MEANINGS, type FieldMeaning } from '../atlasModel/statblocks/model/templateTypes';
import type { RecordShape } from '../detect/detectTypes';
import {
  bool, fontName, hint, hintOrNull, integer, labelPattern, labelWords, lineShapeText, list, look, oneOf, pattern, problem, record, text, type Checker,
} from './profileChecks';
import { PROFILE_LIMITS } from './profileLimits';
import {
  BUILT_IN_PROFILE_PREFIX, PROFILE_FORMAT, PROFILE_VERSION,
  type Placement, type ProfileArt, type ProfileEntries, type ProfileGlyph, type ProfileLabel, type ProfileRareLabel, type ProfileSlot, type ProfileTail, type ProfileVariant, type ReadingProfile,
} from './profileTypes';

/**
 * Reading a profile from untrusted JSON (plan §5.6): a shared file must not smuggle a book's text in
 * or slow the reading down, so every list and string is capped (`profileLimits.ts`), label patterns
 * must compile (`labelPattern.ts`), reader patterns may hold only label-sized literal text, and keys
 * the format does not know are refused. The result is a fresh object holding only what was checked.
 * A profile of a newer format is read without refusing its new keys (which are dropped) and is
 * read-only: Atlas never writes it back.
 */

export interface ProfileParse {
  readonly profile: ReadingProfile | null;
  readonly problems: readonly string[];
  /** Written by a newer importer: used as it is, never saved over. */
  readonly readOnly: boolean;
}

const TOP_KEYS = ['format', 'version', 'id', 'name', 'recognise', 'glyphs', 'variants', 'fieldOrder', 'meaningHints', 'art', 'page'];
const VARIANT_KEYS = ['id', 'shape', 'start', 'signature', 'labels', 'slots', 'entries', 'rareLabels', 'descriptionLook', 'entryLook', 'rest', 'freeText', 'besideLabels', 'skipped'];
const SHAPES: readonly RecordShape[] = ['block', 'table-row'];
const PLACEMENTS: readonly Placement[] = ['inside', 'above', 'below', 'left', 'right', 'overlap', 'previous-page', 'next-page', 'far'];
const SLUG = '[a-z0-9]+(?:-[a-z0-9]+)*';
const VAULT_ID = new RegExp(`^${SLUG}-[a-z0-9]{6}$`);
const BUILT_IN_ID = new RegExp(`^${BUILT_IN_PROFILE_PREFIX}${SLUG}$`);
const VARIANT_ID = new RegExp(`^[a-z0-9]{1,${PROFILE_LIMITS.variantIdLength}}$`);
const MAX_TOLERANCE = 2000;
const MAX_PAGE_OFFSET = 5000;
const MAX_NTH = 32;
const MAX_SEPARATOR = 3;

export function isValidProfileId(id: string): boolean {
  return id.length <= PROFILE_LIMITS.idLength && (VAULT_ID.test(id) || BUILT_IN_ID.test(id));
}

export function isBuiltInProfileId(id: string): boolean {
  return id.startsWith(BUILT_IN_PROFILE_PREFIX);
}

function lookOrNull(check: Checker, value: unknown, path: string): string | null | undefined {
  return value === null ? null : look(check, value, path);
}

function label(check: Checker, value: unknown, path: string): ProfileLabel | undefined {
  const raw = record(check, value, path, ['label', 'target', 'reader']);
  if (!raw) return undefined;
  const source = labelPattern(check, raw.label, `${path}.label`);
  const target = hintOrNull(check, raw.target, `${path}.target`);
  if (source === undefined || target === undefined) return undefined;
  if (raw.reader === undefined) return { label: source, target };
  const reader = pattern(check, raw.reader, `${path}.reader`);
  return reader && { label: source, target, reader };
}

function tailOf(check: Checker, value: unknown, path: string): ProfileTail | undefined {
  const raw = record(check, value, path, ['after', 'target']);
  if (!raw) return undefined;
  const after = text(check, raw.after, `${path}.after`, MAX_SEPARATOR);
  const target = hint(check, raw.target, `${path}.target`);
  if (after === undefined || target === undefined) return undefined;
  return /[\p{L}\p{N}\s]/u.test(after) ? problem(check, `${path}.after`, 'must be a separator, without letters, digits or spaces.') : { after, target };
}

function slot(check: Checker, value: unknown, path: string): ProfileSlot | undefined {
  const raw = record(check, value, path, ['look', 'nth', 'target', 'reader', 'shape', 'tail']);
  if (!raw) return undefined;
  const tone = look(check, raw.look, `${path}.look`);
  const nth = integer(check, raw.nth, `${path}.nth`, 0, MAX_NTH);
  const target = raw.target === undefined ? undefined : hint(check, raw.target, `${path}.target`);
  const reader = raw.reader === undefined ? undefined : pattern(check, raw.reader, `${path}.reader`);
  const shape = raw.shape === undefined ? undefined : lineShapeText(check, raw.shape, `${path}.shape`);
  const tail = raw.tail === undefined ? undefined : tailOf(check, raw.tail, `${path}.tail`);
  if (tone === undefined || nth === undefined || (raw.target !== undefined && !target) || (raw.reader !== undefined && !reader) || (raw.shape !== undefined && shape === undefined) || (raw.tail !== undefined && !tail)) return undefined;
  if (!target && !reader) return problem(check, path, 'must name a field or a reader.');
  return { look: tone, nth, ...(target ? { target } : {}), ...(reader ? { reader } : {}), ...(shape ? { shape } : {}), ...(tail ? { tail } : {}) };
}

function entries(check: Checker, value: unknown, path: string): ProfileEntries | undefined {
  const raw = record(check, value, path, ['head', 'target']);
  if (!raw) return undefined;
  const head = raw.head === null ? null : labelWords(check, raw.head, `${path}.head`);
  const target = hintOrNull(check, raw.target, `${path}.target`);
  return head === undefined || target === undefined ? undefined : { head, target };
}

function rareLabel(check: Checker, value: unknown, path: string): ProfileRareLabel | undefined {
  const raw = record(check, value, path, ['after', 'reader']);
  if (!raw) return undefined;
  const after = raw.after === null ? null : labelWords(check, raw.after, `${path}.after`);
  const reader = pattern(check, raw.reader, `${path}.reader`);
  return after === undefined || !reader ? undefined : { after, reader };
}

function variant(check: Checker, value: unknown, path: string): ProfileVariant | undefined {
  const raw = record(check, value, path, VARIANT_KEYS);
  if (!raw) return undefined;
  const id = typeof raw.id === 'string' && VARIANT_ID.test(raw.id) ? raw.id : problem(check, `${path}.id`, 'must be up to eight lower-case letters or digits.');
  const shape = oneOf(check, raw.shape, `${path}.shape`, SHAPES);
  const start = look(check, raw.start, `${path}.start`);
  const signature = list(check, raw.signature, `${path}.signature`, PROFILE_LIMITS.variantLabels, (entry, at) => labelPattern(check, entry, at));
  const labels = list(check, raw.labels, `${path}.labels`, PROFILE_LIMITS.variantLabels, (entry, at) => label(check, entry, at));
  const slots = list(check, raw.slots, `${path}.slots`, PROFILE_LIMITS.slots, (entry, at) => slot(check, entry, at));
  const heads = list(check, raw.entries, `${path}.entries`, PROFILE_LIMITS.entries, (entry, at) => entries(check, entry, at));
  const rare = list(check, raw.rareLabels, `${path}.rareLabels`, PROFILE_LIMITS.rareLabels, (entry, at) => rareLabel(check, entry, at));
  const descriptionLook = lookOrNull(check, raw.descriptionLook, `${path}.descriptionLook`);
  const entryLook = lookOrNull(check, raw.entryLook, `${path}.entryLook`);
  const rest = hintOrNull(check, raw.rest, `${path}.rest`);
  const freeRaw = raw.freeText === null ? null : record(check, raw.freeText, `${path}.freeText`, ['target', 'bullet']);
  const freeTarget = freeRaw ? hint(check, freeRaw.target, `${path}.freeText.target`) : undefined;
  const freeBullet = freeRaw ? bool(check, freeRaw.bullet, `${path}.freeText.bullet`) : undefined;
  const besideLabels = bool(check, raw.besideLabels, `${path}.besideLabels`);
  const skipped = bool(check, raw.skipped, `${path}.skipped`);
  if (id === undefined || !shape || start === undefined || !signature || !labels || !slots || !heads || !rare || descriptionLook === undefined || entryLook === undefined
    || rest === undefined || freeRaw === undefined || (freeRaw && (!freeTarget || freeBullet === undefined)) || besideLabels === undefined || skipped === undefined) return undefined;
  return {
    id, shape, start, signature, labels, slots, entries: heads, rareLabels: rare, descriptionLook, entryLook, rest,
    freeText: freeRaw && freeTarget && freeBullet !== undefined ? { target: freeTarget, bullet: freeBullet } : null, besideLabels, skipped,
  };
}

function glyph(check: Checker, value: unknown, path: string): ProfileGlyph | undefined {
  const raw = record(check, value, path, ['font', 'code', 'text', 'space']);
  if (!raw) return undefined;
  const font = fontName(check, raw.font, `${path}.font`);
  const code = integer(check, raw.code, `${path}.code`, 0, 0x10ffff);
  const replacement = text(check, raw.text, `${path}.text`, PROFILE_LIMITS.glyphText);
  const space = raw.space === undefined ? undefined : oneOf(check, raw.space, `${path}.space`, ['unicode', 'gid'] as const);
  if (font === undefined || code === undefined || replacement === undefined || (raw.space !== undefined && !space)) return undefined;
  return { font, code, text: replacement, ...(space ? { space } : {}) };
}

function art(check: Checker, value: unknown, path: string): ProfileArt | null | undefined {
  if (value === null) return null;
  const raw = record(check, value, path, ['placements', 'tolerance']);
  if (!raw) return undefined;
  const placements = list(check, raw.placements, `${path}.placements`, PLACEMENTS.length, (entry, at) => oneOf(check, entry, at, PLACEMENTS));
  const tolerance = typeof raw.tolerance === 'number' && raw.tolerance >= 0 && raw.tolerance <= MAX_TOLERANCE ? raw.tolerance : problem(check, `${path}.tolerance`, `must be a number from 0 to ${MAX_TOLERANCE}.`);
  return placements && tolerance !== undefined ? { placements: [...new Set(placements)], tolerance } : undefined;
}

function recognise(check: Checker, value: unknown): ReadingProfile['recognise'] | undefined {
  const raw = record(check, value, 'recognise', ['fonts', 'labels', 'minScore']);
  if (!raw) return undefined;
  const fonts = list(check, raw.fonts, 'recognise.fonts', PROFILE_LIMITS.fonts, (entry, at) => fontName(check, entry, at));
  const labels = list(check, raw.labels, 'recognise.labels', PROFILE_LIMITS.labels, (entry, at) => labelPattern(check, entry, at));
  const minScore = typeof raw.minScore === 'number' && raw.minScore >= 0.5 && raw.minScore <= 1 ? raw.minScore : problem(check, 'recognise.minScore', 'must be a number from 0.5 to 1.');
  return fonts && labels && minScore !== undefined ? { fonts, labels, minScore } : undefined;
}

function page(check: Checker, value: unknown): ReadingProfile['page'] | undefined {
  const raw = record(check, value, 'page', ['printedPageOffset']);
  if (!raw) return undefined;
  if (raw.printedPageOffset === undefined) return {};
  const offset = integer(check, raw.printedPageOffset, 'page.printedPageOffset', -MAX_PAGE_OFFSET, MAX_PAGE_OFFSET);
  return offset === undefined ? undefined : { printedPageOffset: offset };
}

export function parseProfile(input: unknown): ProfileParse {
  const head = typeof input === 'object' && input !== null && !Array.isArray(input) ? (input as Readonly<Record<string, unknown>>) : null;
  if (!head || head.format !== PROFILE_FORMAT) return { profile: null, problems: ['This is not a reading profile.'], readOnly: false };
  const version = head.version;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) return { profile: null, problems: ['version: must be a whole number from 1.'], readOnly: false };
  const readOnly = version > PROFILE_VERSION;
  const check: Checker = { problems: [], strict: !readOnly };
  const raw = record(check, input, 'profile', TOP_KEYS);
  if (!raw) return { profile: null, problems: check.problems, readOnly };
  const id = typeof raw.id === 'string' && isValidProfileId(raw.id) ? raw.id : problem(check, 'id', 'must be "<name>-<six letters or digits>" or a shipped profile\'s id.');
  const name = text(check, raw.name, 'name', PROFILE_LIMITS.nameLength);
  const found = recognise(check, raw.recognise);
  const glyphs = list(check, raw.glyphs, 'glyphs', PROFILE_LIMITS.glyphs, (entry, at) => glyph(check, entry, at));
  const variants = list(check, raw.variants, 'variants', PROFILE_LIMITS.variants, (entry, at) => variant(check, entry, at));
  const ids = new Set(variants?.map((entry) => entry.id) ?? []);
  if (variants && ids.size !== variants.length) problem(check, 'variants', 'have the same id twice.');
  const fieldOrder = list(check, raw.fieldOrder, 'fieldOrder', PROFILE_LIMITS.variants, (entry, at) => {
    const order = record(check, entry, at, ['variant', 'labels']);
    if (!order) return undefined;
    if (typeof order.variant !== 'string' || !ids.has(order.variant)) return problem(check, `${at}.variant`, 'must name one of the profile\'s variants.');
    const labels = list(check, order.labels, `${at}.labels`, PROFILE_LIMITS.variantLabels, (item, path) => labelPattern(check, item, path));
    return labels && { variant: order.variant, labels };
  });
  const meaningHints = list(check, raw.meaningHints, 'meaningHints', PROFILE_LIMITS.meaningHints, (entry, at) => {
    const pair = record(check, entry, at, ['label', 'meaning']);
    const source = pair ? labelPattern(check, pair.label, `${at}.label`) : undefined;
    const meaning = pair ? oneOf<FieldMeaning>(check, pair.meaning, `${at}.meaning`, FIELD_MEANINGS) : undefined;
    return source !== undefined && meaning !== undefined ? { label: source, meaning } : undefined;
  });
  const artRelation = art(check, raw.art, 'art');
  const pageFacts = raw.page === undefined ? null : page(check, raw.page);
  if (check.problems.length || id === undefined || name === undefined || !found || !glyphs || !variants || !fieldOrder || !meaningHints || artRelation === undefined || pageFacts === undefined) {
    return { profile: null, problems: check.problems.length ? check.problems : ['The profile could not be read.'], readOnly };
  }
  return {
    profile: {
      format: PROFILE_FORMAT, version, id, name, recognise: found, glyphs, variants, fieldOrder, meaningHints, art: artRelation,
      ...(pageFacts ? { page: pageFacts } : {}),
    },
    problems: [],
    readOnly,
  };
}
