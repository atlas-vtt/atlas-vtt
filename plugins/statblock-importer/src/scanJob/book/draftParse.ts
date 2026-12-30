import type { FieldValue } from '../../atlasModel/statblocks/model/templateTypes';
import { isPlainRecord } from '../../atlasModel/statblocks/values/fieldValueOf';
import { parseDoubts, storedStatblocks } from '../doubtKind';
import { pdfOf } from '../../book/pdfRecord';
import { isNumber, isString, listOf, rectOf } from '../../store/fileParse';
import { bookSchemaOf } from '../../ownSchema/bookSchemaRecord';
import { bookCorrectionOf } from '../../ownSchema/correctionParse';
import { statblockOf as frameOf } from '../../teach/teachingParse';
import { placesOf } from '../fieldRegions';
import type { CreateMode } from '../../extract/extractionState';
import type { OfferedPart } from '../../textReader/teach/boxes/boxTypes';
import { cutChoiceOf } from '../../cutOut/cutChoice';
import { sayingUncut, withLostCuts } from './lostCuts';
import { importedBefore } from './importedBefore';
import type { Place } from './ground';
import type { BookDraft, Crop, DraftArt, DraftStatblock, DraftToken, FileOf, Imported, LibraryToken, PendingToken, PendingTokens, SaveScope, TokenMade, WrittenFile } from './bookDraft';

/**
 * A draft file read back as untrusted data: every part is checked, and a file of another version,
 * another PDF or another shape is no draft; and a draft as its file keeps it. Pure.
 */

const MODES: readonly CreateMode[] = ['with', 'extended', 'new'];
const SCOPES: readonly SaveScope[] = ['ticked', 'tokens'];

function cropOf(value: unknown): Crop | null {
  if (!isPlainRecord(value) || !isNumber(value.page)) return null;
  const rect = rectOf(value.rect);
  const cut = cutChoiceOf(value.cut);
  return rect ? { page: value.page, rect, ...(cut ? { cut } : {}) } : null;
}

/** A place a statblock was offered to go on at. */
function offerOf(value: unknown): OfferedPart | null {
  const crop = cropOf(value);
  return crop && { ...crop, ...(isPlainRecord(value) && value.before === true ? { before: true } : {}) };
}

/** A statblock's art. Drafts written before art could come from the vault hold a crop's page and rect alone. */
function artOf(value: unknown): DraftArt | null {
  if (!isPlainRecord(value)) return null;
  // A token chosen from Atlas's library was taken over as it was before: its picture is what was chosen.
  const path = value.kind === 'library' ? value.imagePath : value.path;
  if (value.kind === 'vault' || value.kind === 'library') return isString(path) && path !== '' ? { kind: 'vault', path } : null;
  const crop = cropOf(value.kind === 'crop' ? value.crop : value.kind === undefined ? value : null);
  return crop ? { kind: 'crop', crop } : null;
}

/** JSON never holds `undefined`, so a parsed record is a record of field values. */
export function fieldsOf(value: unknown): Readonly<Record<string, FieldValue>> | null {
  return isPlainRecord(value) ? (value as Record<string, FieldValue>) : null;
}

function statblockOf(value: unknown): DraftStatblock | null {
  if (!isPlainRecord(value) || !isString(value.id) || !isNumber(value.page) || typeof value.included !== 'boolean') return null;
  const rect = rectOf(value.rect);
  const read = fieldsOf(value.read);
  const fields = fieldsOf(value.fields);
  const doubts = parseDoubts(value.flags);
  const art = value.art === null ? null : artOf(value.art);
  const continuation = value.continuation === undefined ? undefined : rectOf(value.continuation);
  const further = value.furtherParts === undefined ? undefined : listOf(value.furtherParts, cropOf);
  // Drafts written before a statblock had a template of its own name the book's.
  const templateId = value.templateId ?? null;
  if (!rect || !read || !fields || !doubts || (value.art !== null && !art) || continuation === null || further === null || !(templateId === null || isString(templateId))) return null;
  const offers = Array.isArray(value.offers) ? listOf(value.offers, offerOf) : null;
  const removed = art === null && value.artRemovedInVault === true ? { artRemovedInVault: true as const } : {};
  const accepted = Array.isArray(value.accepted) && value.accepted.length > 0 && value.accepted.every(isString) ? { accepted: value.accepted } : {};
  const kind = isString(value.kind) ? { kind: value.kind } : {};
  const own = { ...(value.ticked === true ? { ticked: true as const } : {}), ...(value.unticked === true ? { unticked: true as const } : {}), ...(value.again === true ? { again: true as const } : {}), ...(value.boxed === true ? { boxed: true as const } : {}), ...(value.drawn === true ? { drawn: true as const } : {}), ...(value.anew === true ? { anew: true as const } : {}), ...(value.otherwise === true ? { otherwise: true as const } : {}), ...(value.worked === true ? { worked: true as const } : {}) };
  return { id: value.id, page: value.page, rect, ...(continuation ? { continuation } : {}), ...(further?.length ? { furtherParts: further } : {}), ...(offers?.length ? { offers } : {}), read, fields, doubts, ...placesOf(value), ...accepted, included: value.included, ...own, art, ...removed, templateId, ...kind };
}

/** Where a statblock the user removed stood. */
function removedOf(value: unknown): Place | null {
  if (!isPlainRecord(value)) return null;
  const parts = listOf(value.parts, cropOf);
  const name = rectOf(value.name);
  return parts && parts.length > 0 ? { parts, ...(name ? { name } : {}) } : null;
}

function tokenOf(value: unknown): DraftToken | null {
  if (!isPlainRecord(value) || !isString(value.id) || !isString(value.name)) return null;
  const crop = cropOf(value.crop);
  return crop ? { id: value.id, name: value.name, crop, ...(isString(value.statblock) ? { statblock: value.statblock } : {}), ...(value.again === true ? { again: true as const } : {}) } : null;
}

function fileOfOf(value: unknown): FileOf | null {
  if (!isPlainRecord(value)) return null;
  if (value.kind === 'template') return isString(value.for) ? { kind: 'template', for: value.for } : { kind: 'template' };
  if ((value.kind === 'note' || value.kind === 'art' || value.kind === 'token') && isString(value.id)) return { kind: value.kind, id: value.id };
  return null;
}

function writtenOf(value: unknown): WrittenFile | null {
  if (!isPlainRecord(value) || !isString(value.path) || !isString(value.written) || !isString(value.made)) return null;
  const of = fileOfOf(value.of);
  if (!of) return null;
  const image = value.image === null || isString(value.image) ? { image: value.image } : {};
  const base = fieldsOf(value.base);
  return { of, path: value.path, written: value.written, made: value.made, ...(isString(value.templateId) ? { templateId: value.templateId } : {}), ...image, ...(base ? { base } : {}) };
}

/** Drafts written before a token's parts were kept hold one fingerprint of them: every part counts as changed, once. */
const MADE_BEFORE: TokenMade = { art: '', name: '', statblockPath: null };

function tokenMadeOf(value: unknown): TokenMade | null {
  if (isString(value)) return MADE_BEFORE;
  if (!isPlainRecord(value) || !isString(value.art) || !isString(value.name) || !(value.statblockPath === null || isString(value.statblockPath))) return null;
  return { art: value.art, name: value.name, statblockPath: value.statblockPath, ...(isString(value.ring) ? { ring: value.ring } : {}) };
}

function libraryTokenOf(value: unknown): LibraryToken | null {
  if (!isPlainRecord(value) || !isString(value.tokenId) || !isString(value.imagePath) || !isPlainRecord(value.of)) return null;
  const { kind, id } = value.of;
  const made = tokenMadeOf(value.made);
  if ((kind !== 'art' && kind !== 'token') || !isString(id) || !made) return null;
  return { of: { kind, id }, tokenId: value.tokenId, imagePath: value.imagePath, made, ...(value.linked === true ? { linked: true } : {}), ...(value.tagged === true ? { tagged: true } : {}) };
}

/** A token of the user's own that an import took for a statblock's before: it is theirs again, and the statblock gets its own. */
const isTheirs = (value: unknown): boolean => isPlainRecord(value) && value.chosen === true;

function pendingTokenOf(value: unknown): PendingToken | null {
  if (!isPlainRecord(value) || !isPlainRecord(value.of)) return null;
  const { kind, id } = value.of;
  const made = tokenMadeOf(value.made);
  return (kind === 'art' || kind === 'token') && isString(id) && made ? { of: { kind, id }, made, ...(isString(value.key) ? { key: value.key } : {}) } : null;
}

/** The tokens an Import may have made unheard; a record that is none waits on nothing, and the draft stays. */
function pendingOf(value: unknown): Pick<BookDraft, 'pending'> {
  if (!isPlainRecord(value) || !isString(value.collectionId)) return {};
  const known = listOf(value.known, (id) => (isString(id) ? id : null));
  const tokens = listOf(value.tokens, pendingTokenOf);
  const pending: PendingTokens | null = known && tokens && tokens.length > 0 ? { collectionId: value.collectionId, known, tokens } : null;
  return pending ? { pending } : {};
}

/** What imports took; `null` in a draft written before that was kept. */
function importedOf(value: unknown): Imported | null {
  if (!isPlainRecord(value)) return null;
  return Object.fromEntries(Object.entries(value).flatMap(([key, item]) => (isPlainRecord(item) && isString(item.asked) ? [[key, { at: isNumber(item.at) ? item.at : null, asked: item.asked }] as const] : [])));
}

/** The draft as its file keeps it. */
export function draftFile(draft: BookDraft): unknown {
  const { imported, ...said } = sayingUncut(draft);
  return { ...said, statblocks: storedStatblocks(said.statblocks), imports: imported };
}

/** The square of the token or statblock `id` as its file has it. */
function rawCropOf(list: unknown, id: string): Record<string, unknown> | null {
  const owner: unknown = Array.isArray(list) ? list.find((each: unknown) => isPlainRecord(each) && each.id === id) : null;
  if (!isPlainRecord(owner)) return null;
  const crop = isPlainRecord(owner.crop) ? owner.crop : isPlainRecord(owner.art) ? owner.art.crop : null;
  return isPlainRecord(crop) ? crop : null;
}

export function parseDraft(text: string, sha256: string): BookDraft | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isPlainRecord(raw) || raw.version !== 1 || !isPlainRecord(raw.pdf)) return null;
  const pdf = pdfOf(raw.pdf, sha256);
  if (!pdf) return null;
  const createMode = MODES.find((mode) => mode === raw.createMode);
  const statblocks = listOf(raw.statblocks, statblockOf);
  const tokens = listOf(raw.tokens, tokenOf);
  const saved = listOf(raw.saved, writtenOf);
  // Drafts written before saves put tokens into Atlas's library have neither of these.
  const library = listOf(Array.isArray(raw.library) ? raw.library.filter((token: unknown) => !isTheirs(token)) : raw.library ?? [], libraryTokenOf);
  const collectionId = raw.collectionId ?? null;
  const removed = Array.isArray(raw.removed) ? listOf(raw.removed, removedOf) : null;
  const saveScope = SCOPES.find((scope) => scope === raw.saveScope) ?? 'ticked';
  const imported = importedOf(raw.imports);
  const schema = raw.schema === undefined ? null : bookSchemaOf(raw.schema);
  const through = listOf(raw.through, (each) => bookCorrectionOf(each, frameOf));
  if (!createMode || !isString(raw.folder) || !(raw.templateId === null || isString(raw.templateId)) || !statblocks || !tokens || !saved || !library || !(collectionId === null || isString(collectionId))) return null;
  const draft: Omit<BookDraft, 'imported'> = {
    version: 1,
    pdf,
    templateId: raw.templateId,
    createMode,
    folder: raw.folder,
    collectionId,
    statblocks,
    ...(removed && removed.length > 0 ? { removed } : {}),
    tokens,
    ...(isNumber(raw.tokensMade) ? { tokensMade: raw.tokensMade } : {}),
    saved,
    library,
    saveScope,
    ...(raw.initials === false ? { initials: false as const } : {}),
    ...pendingOf(raw.pending),
    ...(schema ? { schema } : {}),
    ...(through && through.length > 0 ? { through } : {}),
  };
  const uncut = (kind: 'token' | 'art', id: string): boolean => rawCropOf(kind === 'token' ? raw.tokens : raw.statblocks, id)?.cut === undefined;
  const whole = withLostCuts({ ...draft, imported: imported ?? {} }, uncut);
  return imported ? whole : { ...whole, imported: importedBefore(whole) };
}
