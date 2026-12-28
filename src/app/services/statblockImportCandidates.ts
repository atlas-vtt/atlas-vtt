import { normalizePath, type App, type TFile } from 'obsidian';
import { getFantasyStatblocksApi, type FantasyStatblocksCreature } from './FantasyStatblocksService';
import { statblockDisplayName } from '../creatures/statblockRating';
import { boundedList } from '../creatures/statblockValues';
import type { CollectionMetadata, TokenAsset } from './AssetService';
import { frontmatterCreature, type BestiaryLookup } from '../creatures/linkedCreature';
import { tokenSizeFromStatblock } from '../pixi/token-renderer/tokenSizing';
import { cachedFrontmatter, frontmatterSource, statblockSourceOf } from '../statblocks/notes/statblockSource';
import { libraryLoaded, readStatblock } from '../statblocks/resolve/readStatblock';
import { TemplateLibrary } from '../statblocks/library/TemplateLibrary';
import type { LibraryTemplate } from '../statblocks/model/resolvedTypes';
import { isBuiltInTemplateId, type TemplateId } from '../statblocks/model/templateTypes';
import { NO_MEANINGS, meaningsOf, withFormerKeysAliased } from '../statblocks/resolve/fieldMeanings';
import { STATBLOCK_IMAGE_KEYS, type StatblockImageKey } from './statblockImageKeys';
import { formatList, t } from '../i18n';
import { isVaultImage } from '../utils/vaultImage';
import { takesExtension } from '../utils/assetFormats';
import { statblockImageFile } from '../statblocks/render/shared/statblockImage';

export type StatblockImportStatus = 'ready' | 'imported' | 'missing-image' | 'remote-image' | 'conflict';
export interface StatblockImportCandidate {
  path: string;
  name: string;
  status: StatblockImportStatus;
  detail: string;
  imagePath?: string;
  layoutName?: string;
  showRing?: boolean;
  /** Default token footprint read from the creature's size, when it names one. */
  size?: number;
  /** Other collections that already hold a token linked to this note (the destination does not). */
  otherCollections?: readonly string[];
}

/** Fantasy Statblocks hands out bestiary creatures with links encoded as `<STATBLOCK-WIKI-LINK>path|alias<STATBLOCK-WIKI-LINK>`. */
const ENCODED_STATBLOCK_LINK = /^<STATBLOCK-(WIKI|MARKDOWN)-LINK>([\s\S]+?)(?:\|[\s\S]*)?<STATBLOCK-\1-LINK>$/;

function decodeStatblockLink(reference: string): string {
  const [, kind, path] = ENCODED_STATBLOCK_LINK.exec(reference) ?? [];
  if (!path) return reference;
  if (kind === 'WIKI') return path.trim();
  try { return decodeURI(path.trim()); } catch { return path.trim(); }
}

/** YAML interprets unquoted [[links]] as nested arrays. */
export function imageReference(value: unknown): string | undefined {
  const reference = typeof value === 'string' ? value.trim()
    : Array.isArray(value) ? boundedList(value).flat(Infinity).find((item: unknown): item is string => typeof item === 'string' && Boolean(item.trim()))?.trim()
    : undefined;
  return reference ? decodeStatblockLink(reference) : undefined;
}

/** The first artwork field of a statblock that holds a reference, with that reference. */
export function statblockImageField(fields: Readonly<Record<string, unknown>>): { key: StatblockImageKey; reference: string } | undefined {
  for (const key of STATBLOCK_IMAGE_KEYS) {
    const reference = imageReference(fields[key]);
    if (reference) return { key, reference };
  }
  return undefined;
}

/** The vault image a statblock's image reference (wikilink or path) points at, resolved relative to `sourcePath` (`statblockImageFile`). */
export function localImage(app: App, reference: string, sourcePath: string): TFile | null {
  const file = statblockImageFile(app, reference, sourcePath);
  return file !== null && isVaultImage(file) ? file : null;
}

/** `localImage`, or a video a token plays as its art: what a statblock's picture may be when a token is made of it. */
function localTokenArt(app: App, reference: string, sourcePath: string): TFile | null {
  const file = statblockImageFile(app, reference, sourcePath);
  return file !== null && (isVaultImage(file) || takesExtension('token-video', file.extension)) ? file : null;
}

/**
 * The bestiary a scan reads besides the notes: Fantasy Statblocks' once it
 * has resolved, and none without the plugin, when native statblocks and
 * Fantasy Statblocks' notes are read from the notes alone.
 */
export function requireResolvedBestiary(): FantasyStatblocksCreature[] {
  const api = getFantasyStatblocksApi();
  if (!api) return [];
  if (!api.isResolved()) throw new Error('Fantasy Statblocks is still loading. Try scanning again in a moment.');
  return api.getBestiaryCreatures();
}

/** Bestiary entries and the tokens linked to each note, by normalized note path. */
export interface StatblockLookup {
  creatures: ReadonlyMap<string, FantasyStatblocksCreature>;
  tokens: ReadonlyMap<string, readonly TokenAsset[]>;
  /** Destination collection id when scanning or importing into a specific collection. */
  collection?: string;
  /** Display name of each collection (keyed by lowercased collection id). */
  collectionNames?: ReadonlyMap<string, string>;
  /** The same entries as the resolver reads them. */
  bestiary: BestiaryLookup;
}

export interface StatblockLookupOptions {
  collection?: string;
  collections?: readonly Pick<CollectionMetadata, 'id' | 'name'>[];
}

function sameCollection(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

function collectionNamesOf(tokens: readonly TokenAsset[], names?: ReadonlyMap<string, string>): string[] {
  return [...new Set(tokens.map((token) => names?.get(token.collection.toLowerCase()) ?? token.collection))]
    .sort((a, b) => a.localeCompare(b));
}

/** Built once per scan: looking notes up in the bestiary one by one grows with notes × creatures. */
export function statblockLookup(
  assets: readonly TokenAsset[],
  bestiary: readonly FantasyStatblocksCreature[],
  options?: StatblockLookupOptions,
): StatblockLookup {
  const creatures = new Map<string, FantasyStatblocksCreature>();
  for (const creature of bestiary) {
    const path = creature.path && normalizePath(creature.path);
    if (path && !creatures.has(path)) creatures.set(path, creature);
  }
  const tokens = new Map<string, TokenAsset[]>();
  for (const asset of assets) {
    if (!asset.statblockPath) continue;
    const path = normalizePath(asset.statblockPath);
    tokens.set(path, [...(tokens.get(path) ?? []), asset]);
  }
  const collectionNames = options?.collections
    ? new Map(options.collections.map((entry) => [entry.id.toLowerCase(), entry.name]))
    : undefined;
  return {
    creatures,
    tokens,
    ...(options?.collection !== undefined && { collection: options.collection }),
    ...(collectionNames && { collectionNames }),
    bestiary: { api: getFantasyStatblocksApi(), byPath: creatures },
  };
}

/** The template a native statblock was resolved with, so a cached scan detects template edits. */
export interface NativeTemplateRead {
  id: TemplateId;
  template: LibraryTemplate | null;
}

/** Note-level fields read from a statblock note, independent of library tokens, destination collection, and vault images. */
export interface ParsedStatblockNote {
  path: string;
  name: string;
  layoutName: string;
  resolved: boolean;
  imageRef?: string;
  size?: number;
}

/** Result of reading one note: `parsed` is null when the note defines no statblock. */
export interface NoteStatblockRead {
  parsed: ParsedStatblockNote | null;
  templateRead?: NativeTemplateRead;
  /** True when Fantasy Statblocks' bestiary or layouts took part in reading this note. */
  usesFantasy: boolean;
}

/**
 * Reads a single note's statblock fields without touching library tokens or checking whether
 * the referenced artwork exists. Native notes skip formula evaluation (`withReferencesFilled`)
 * because import candidates only read the raw fields, template meanings, and template name.
 */
export async function parseStatblockNote(app: App, file: TFile, lookup: StatblockLookup): Promise<NoteStatblockRead> {
  const path = normalizePath(file.path);
  const frontmatter = file.extension === 'md' ? cachedFrontmatter(app, file) : undefined;
  const fmSource = file.extension === 'md' ? frontmatterSource(frontmatter) : null;
  if (fmSource?.kind === 'atlas') {
    const library = TemplateLibrary.forApp(app);
    let found = library.get(fmSource.templateId);
    if (!found && !isBuiltInTemplateId(fmSource.templateId) && library.isLoading()) {
      await libraryLoaded(library);
      found = library.get(fmSource.templateId);
    }
    const fields = frontmatterCreature(found ? withFormerKeysAliased(frontmatter ?? {}, found.template.fields) : (frontmatter ?? {}), path);
    const meanings = found ? meaningsOf(found.template.fields) : NO_MEANINGS;
    const name = statblockDisplayName(fields, meanings) || file.basename;
    const layoutName = found?.name ?? t('sbImport.unspecified');
    const imageRef = statblockImageField(fields)?.reference;
    const size = tokenSizeFromStatblock(fields, meanings);
    return {
      parsed: {
        path,
        name,
        layoutName,
        resolved: true,
        ...(imageRef !== undefined && { imageRef }),
        ...(size !== undefined && { size }),
      },
      templateRead: { id: fmSource.templateId, template: found },
      usesFantasy: false,
    };
  }
  if (!fmSource && !lookup.creatures.has(path) && !(await statblockSourceOf(app, file))) {
    return { parsed: null, usesFantasy: false };
  }
  const statblock = await readStatblock(app, path, lookup.bestiary);
  const name = (statblock && statblockDisplayName(statblock.fields, statblock.meanings)) || file.basename;
  const layoutName = statblock?.lookName ?? t('sbImport.unspecified');
  if (!statblock) return { parsed: { path, name, layoutName, resolved: false }, usesFantasy: true };
  const imageRef = statblockImageField(statblock.fields)?.reference;
  const size = tokenSizeFromStatblock(statblock.fields, statblock.meanings);
  return {
    parsed: {
      path,
      name,
      layoutName,
      resolved: true,
      ...(imageRef !== undefined && { imageRef }),
      ...(size !== undefined && { size }),
    },
    usesFantasy: true,
  };
}

/** Derives a row's current import status, linked collections, and artwork path from live tokens and vault files. */
export function candidateFromParsed(app: App, parsed: ParsedStatblockNote, lookup: StatblockLookup): StatblockImportCandidate {
  const { path, name, layoutName, resolved, imageRef, size } = parsed;
  const row = { path, name, layoutName };
  const linked = lookup.tokens.get(path) ?? [];
  const existing = lookup.collection !== undefined
    ? linked.find((token) => sameCollection(token.collection, lookup.collection!))
    : linked[0];
  if (existing) return { ...row, status: 'imported', detail: t('sbCandidate.imported'), imagePath: existing.imagePath, showRing: existing.showRing !== false };
  if (!resolved) return { ...row, status: 'conflict', detail: t('sbCandidate.unresolved') };
  if (!imageRef) return { ...row, status: 'missing-image', detail: t('sbCandidate.noImage') };
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(imageRef)) return { ...row, status: 'remote-image', detail: t('sbCandidate.remote') };
  const imageFile = localTokenArt(app, imageRef, path);
  if (!imageFile) return { ...row, status: 'missing-image', detail: t('sbCandidate.missingImage') };
  const otherCollections = lookup.collection !== undefined ? collectionNamesOf(linked, lookup.collectionNames) : [];
  const detail = otherCollections.length > 0
    ? t('sbCandidate.inOtherCollection', { collections: formatList(otherCollections) })
    : t('sbCandidate.ready');
  return {
    ...row,
    status: 'ready',
    detail,
    imagePath: imageFile.path,
    ...(size !== undefined && { size }),
    ...(otherCollections.length > 0 && { otherCollections }),
  };
}

/**
 * The import row of a note, read by the resolver: its layout column names the template or
 * Fantasy Statblocks layout it renders with. Identity is always the note path; a matching
 * basename is not proof of a statblock.
 */
export async function statblockImportCandidate(app: App, file: TFile, lookup: StatblockLookup): Promise<StatblockImportCandidate | null> {
  const { parsed } = await parseStatblockNote(app, file, lookup);
  return parsed ? candidateFromParsed(app, parsed, lookup) : null;
}
