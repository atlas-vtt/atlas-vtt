import type { FieldValue } from '../../atlasModel/statblocks/model/templateTypes';
import { isPlainRecord } from '../../atlasModel/statblocks/values/fieldValueOf';
import { parseDoubts, storedStatblocks } from '../doubtKind';
import { pdfOf } from '../../book/pdfRecord';
import { isNumber, isString, listOf, rectOf } from '../../store/fileParse';
import { bookSchemaOf } from '../../ownSchema/bookSchemaRecord';
import { placesOf } from '../fieldRegions';
import type { CreateMode } from '../../extract/extractionState';
import type { BoxedStatblock } from '../../textReader/teach/boxes/boxTypes';
import type { BookDraft, Crop, DraftArt, DraftStatblock, DraftToken, FileOf, LibraryToken, PendingToken, PendingTokens, SaveScope, TokenMade, WrittenFile } from './bookDraft';

/**
 * A draft file read back as untrusted data: every part is checked, and a file of another version,
 * another PDF or another shape is no draft; and a draft as its file keeps it. Pure.
 */

const MODES: readonly CreateMode[] = ['with', 'extended', 'new'];
const SCOPES: readonly SaveScope[] = ['ticked', 'art', 'tokens'];

function cropOf(value: unknown): Crop | null {
  if (!isPlainRecord(value) || !isNumber(value.page)) return null;
  const rect = rectOf(value.rect);
  return rect ? { page: value.page, rect } : null;
}

/** A statblock's art. Drafts written before art could come from the vault hold a crop's page and rect alone. */
function artOf(value: unknown): DraftArt | null {
  if (!isPlainRecord(value)) return null;
  if (value.kind === 'vault') return isString(value.path) && value.path !== '' ? { kind: 'vault', path: value.path } : null;
  if (value.kind === 'library') {
    const { tokenId, imagePath, linksNote } = value;
    return isString(tokenId) && tokenId !== '' && isString(imagePath) && imagePath !== '' && typeof linksNote === 'boolean' ? { kind: 'library', tokenId, imagePath, linksNote } : null;
  }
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
  const removed = art === null && value.artRemovedInVault === true ? { artRemovedInVault: true as const } : {};
  const accepted = Array.isArray(value.accepted) && value.accepted.length > 0 && value.accepted.every(isString) ? { accepted: value.accepted } : {};
  const kind = isString(value.kind) ? { kind: value.kind } : {};
  const own = { ...(value.unticked === true ? { unticked: true as const } : {}), ...(value.boxed === true ? { boxed: true as const } : {}), ...(value.worked === true ? { worked: true as const } : {}) };
  return { id: value.id, page: value.page, rect, ...(continuation ? { continuation } : {}), ...(further?.length ? { furtherParts: further } : {}), read, fields, doubts, ...placesOf(value), ...accepted, included: value.included, ...own, art, ...removed, templateId, ...kind };
}

/** The frame of a statblock the user removed, or an import wrote. */
function frameOf(value: unknown): BoxedStatblock | null {
  const parts = isPlainRecord(value) ? listOf(value.parts, cropOf) : null;
  return parts && parts.length > 0 ? { parts } : null;
}

function tokenOf(value: unknown): DraftToken | null {
  if (!isPlainRecord(value) || !isString(value.id) || !isString(value.name)) return null;
  const crop = cropOf(value.crop);
  return crop ? { id: value.id, name: value.name, crop } : null;
}

function fileOfOf(value: unknown): FileOf | null {
  if (!isPlainRecord(value)) return null;
  if (value.kind === 'template') return isString(value.for) ? { kind: 'template', for: value.for } : { kind: 'template' };
  if ((value.kind === 'note' || value.kind === 'art' || value.kind === 'token' || value.kind === 'print') && isString(value.id)) return { kind: value.kind, id: value.id };
  return null;
}

function writtenOf(value: unknown): WrittenFile | null {
  if (!isPlainRecord(value) || !isString(value.path) || !isString(value.written) || !isString(value.made)) return null;
  const of = fileOfOf(value.of);
  if (!of) return null;
  const image = value.image === null || isString(value.image) ? { image: value.image } : {};
  const base = fieldsOf(value.base);
  const frame = frameOf(value.frame);
  return { of, path: value.path, written: value.written, made: value.made, ...(isString(value.templateId) ? { templateId: value.templateId } : {}), ...image, ...(base ? { base } : {}), ...(frame ? { frame } : {}) };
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
  return { of: { kind, id }, tokenId: value.tokenId, imagePath: value.imagePath, made, ...(value.linked === true ? { linked: true } : {}), ...(value.chosen === true ? { chosen: true } : {}), ...(value.tagged === true ? { tagged: true } : {}) };
}

function pendingTokenOf(value: unknown): PendingToken | null {
  if (!isPlainRecord(value) || !isPlainRecord(value.of)) return null;
  const { kind, id } = value.of;
  const made = tokenMadeOf(value.made);
  return (kind === 'art' || kind === 'token') && isString(id) && made ? { of: { kind, id }, made } : null;
}

/** The tokens an Import may have made unheard; a record that is none waits on nothing, and the draft stays. */
function pendingOf(value: unknown): Pick<BookDraft, 'pending'> {
  if (!isPlainRecord(value) || !isString(value.collectionId)) return {};
  const known = listOf(value.known, (id) => (isString(id) ? id : null));
  const tokens = listOf(value.tokens, pendingTokenOf);
  const pending: PendingTokens | null = known && tokens && tokens.length > 0 ? { collectionId: value.collectionId, known, tokens } : null;
  return pending ? { pending } : {};
}

/** The draft as its file keeps it. The pictures of printed statblocks stand apart from the other files: a plugin older than they are reads the draft without them, not at all otherwise. */
export function draftFile(draft: BookDraft): unknown {
  const prints = draft.saved.filter((file) => file.of.kind === 'print');
  return { ...draft, statblocks: storedStatblocks(draft.statblocks), saved: draft.saved.filter((file) => file.of.kind !== 'print'), ...(prints.length > 0 ? { prints } : {}) };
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
  const files = listOf(raw.saved, writtenOf);
  const prints = listOf(raw.prints ?? [], writtenOf);
  const saved = files && prints ? [...files, ...prints] : null;
  // Drafts written before saves put tokens into Atlas's library have neither of these.
  const library = listOf(raw.library ?? [], libraryTokenOf);
  const collectionId = raw.collectionId ?? null;
  // Drafts written before a save could leave out statblocks without art, or knew whether it still held, have neither.
  const removed = Array.isArray(raw.removed) ? listOf(raw.removed, frameOf) : null;
  const saveScope = SCOPES.find((scope) => scope === raw.saveScope) ?? 'ticked';
  const savedContent = isString(raw.savedContent) ? raw.savedContent : null;
  const schema = raw.schema === undefined ? null : bookSchemaOf(raw.schema);
  if (!createMode || !isString(raw.folder) || !(raw.templateId === null || isString(raw.templateId)) || !statblocks || !tokens || !saved || !library || !(collectionId === null || isString(collectionId))) return null;
  return {
    version: 1,
    pdf,
    templateId: raw.templateId,
    createMode,
    folder: raw.folder,
    collectionId,
    statblocks,
    ...(removed && removed.length > 0 ? { removed } : {}),
    tokens,
    saved,
    library,
    saveScope,
    savedContent,
    ...pendingOf(raw.pending),
    ...(schema ? { schema } : {}),
    ...(raw.noPrints === true ? { noPrints: true as const } : {}),
  };
}
