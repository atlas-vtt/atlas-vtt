import type { ProcessedImage } from '../../../../imageProcessing/imageProcessing';
import type { MapAsset, TokenAsset } from '../../../../services/AssetService';
import type { CreatorMode, TokenPreview } from './types';
import { keepHeld, releaseHeld } from '../../../../ringPanel/heldPictures';
import { picturesOfLooks } from '../../../../tokenLooks/lookPictures';

/**
 * What a background conversion was started for: a framed token's default crop, or the whole image.
 * Kept art (`keptArtOf`) comes out whole either way, and its save takes it from `optimizeUpload`'s shared conversion.
 */
export type PreviewConversionKind = 'default-crop' | 'whole';

/** A finished background conversion, kept with its preview so saving does not convert the image again. */
export interface KeptConversion {
  result: Promise<ProcessedImage | undefined>;
  kind: PreviewConversionKind;
}

/** Whose previews are in doubt: the draft of a kind of creator, or one creator that makes a plugin's cards. */
export type DraftOwner = CreatorMode | symbol;

/** The images a creator held when it closed without saving them. */
export interface CreatorDraft {
  previews: readonly TokenPreview[];
  conversions: ReadonlyMap<string, KeptConversion>;
}

/** A preview whose save may or may not have registered it, with the art that save stored for it. */
export interface UnsettledPreview {
  id: string;
  art: string;
  /** The record that save tried to register. */
  record?: TokenAsset | MapAsset;
}

/**
 * Where an unsettled preview stands: a record names its art and is on disk (`stored`), neither memory nor disk holds
 * a record of its art (`unregistered`), or the two disagree or cannot be read (`unknown`).
 */
export type DraftStanding = 'stored' | 'unregistered' | 'unknown';

/** The creator's own choices: the collection picked in it (for the collection it was opened in) and the statblock role. */
export interface CreatorSettings {
  collection?: { openedFor: string; chosen: string };
  statblockRoleId?: string | null;
}

// A creator closed by Escape, its × or the backdrop keeps its work for the session: reopening shows it as it was left.
// Only saving it or Discard clears it.
const drafts = new Map<CreatorMode, CreatorDraft>();
const settings = new Map<CreatorMode, CreatorSettings>();
// A save goes on for a moment after its creator closed, and a creator may open with the draft before it ends.
const takers = new Map<CreatorMode, (ids: readonly string[]) => void>();
const saves = new Map<CreatorMode, Promise<void>>();
// Previews of a save that could not tell whether it registered them, until a creator opening asks the library.
const unsettled = new Map<DraftOwner, readonly UnsettledPreview[]>();
// The pictures its cards' looks hold (`holdPicture`) are a draft's until it goes.
keepHeld(() => picturesOfLooks([...drafts.values()].flatMap((draft) => draft.previews)));

function revokePreviews(previews: readonly TokenPreview[]): void {
  for (const preview of previews) if (preview.previewUrl.startsWith('blob:')) URL.revokeObjectURL(preview.previewUrl);
}

/** The draft a creator of this kind left, if any. */
export function creatorDraft(mode: CreatorMode): CreatorDraft | undefined {
  return drafts.get(mode);
}

/** Keeps what a closing creator holds; a creator closing empty leaves no draft. */
export function keepCreatorDraft(mode: CreatorMode, draft: CreatorDraft): void {
  if (draft.previews.length === 0) drafts.delete(mode);
  else drafts.set(mode, draft);
}

/**
 * Forgets the draft without revoking its images: the creator that opened with it holds them now, and
 * `removeSaved` takes out those the closed creator's save stores later, until the returned release.
 * Those it stored between that creator's render with `opened` and this take have left the draft already.
 */
export function takeCreatorDraft(mode: CreatorMode, opened: CreatorDraft, removeSaved: (ids: readonly string[]) => void): () => void {
  const kept = new Set(drafts.get(mode)?.previews.map(p => p.id));
  const saved = opened.previews.filter(p => !kept.has(p.id)).map(p => p.id);
  drafts.delete(mode);
  takers.set(mode, removeSaved);
  if (saved.length > 0) removeSaved(saved);
  return () => { if (takers.get(mode) === removeSaved) takers.delete(mode); };
}

/** Previews a closed creator's save stored: they leave the creator that opened with its draft since, or else the draft. */
export function dropSavedPreviews(mode: CreatorMode, ids: readonly string[]): void {
  const taker = takers.get(mode);
  if (taker) return taker(ids);
  const draft = drafts.get(mode);
  if (!draft) return;
  const saved = new Set(ids);
  revokePreviews(draft.previews.filter(p => saved.has(p.id)));
  keepCreatorDraft(mode, {
    ...draft,
    previews: draft.previews.filter(p => !saved.has(p.id)),
    conversions: new Map([...draft.conversions].filter(([id]) => !saved.has(id))),
  });
}

/** Runs a creator's save, which a creator of this kind that opens before it ends waits for: it may store previews of the draft. */
export function keepCreatorSave<T>(mode: CreatorMode, save: Promise<T>): Promise<T> {
  const settled = save.then(() => undefined, () => undefined);
  saves.set(mode, settled);
  void settled.then(() => { if (saves.get(mode) === settled) saves.delete(mode); });
  return save;
}

/** The save a creator of this kind runs, if one does; it settles once that save ended, whatever its outcome. */
export function runningCreatorSave(mode: CreatorMode): Promise<void> | undefined {
  return saves.get(mode);
}

/** Previews a save may or may not have registered: saving them again could register them twice. */
export function keepUnsettledPreviews(owner: DraftOwner, previews: readonly UnsettledPreview[]): void {
  unsettled.set(owner, [...(unsettled.get(owner) ?? []), ...previews]);
}

export function hasUnsettledPreviews(owner: DraftOwner): boolean {
  return unsettled.has(owner);
}

/** Forgets the previews in doubt of a creator that is gone, and gives them back. */
export function takeUnsettledPreviews(owner: symbol): readonly UnsettledPreview[] {
  const left = unsettled.get(owner) ?? [];
  unsettled.delete(owner);
  return left;
}

function keepUnsettledOnly(owner: DraftOwner, left: readonly UnsettledPreview[]): void {
  if (left.length > 0) unsettled.set(owner, left);
  else unsettled.delete(owner);
}

/** Previews the GM took out of the creator: Create can no longer register them twice. */
export function forgetUnsettledPreviews(owner: DraftOwner, ids: readonly string[]): void {
  const removed = new Set(ids);
  keepUnsettledOnly(owner, (unsettled.get(owner) ?? []).filter(preview => !removed.has(preview.id)));
}

/**
 * Settles the unsettled previews by where each stands (`standingsOf`): the stored ones leave by `removeSaved`, as a
 * closed creator's saved previews do, those no record names are previews like any other, and the others stay
 * unsettled for the next creator that asks. So does a preview kept while this asks. Returns how many were stored.
 */
export async function settleCreatorDraft(
  owner: DraftOwner,
  standingsOf: (waiting: readonly UnsettledPreview[]) => Promise<ReadonlyMap<UnsettledPreview, DraftStanding>>,
  removeSaved: (ids: readonly string[]) => void,
): Promise<number> {
  const waiting = unsettled.get(owner);
  if (!waiting) return 0;
  const standings = await standingsOf(waiting);
  const known = new Set(waiting.filter(preview => standings.get(preview) === 'stored' || standings.get(preview) === 'unregistered'));
  keepUnsettledOnly(owner, (unsettled.get(owner) ?? []).filter(preview => !known.has(preview)));
  const stored = waiting.filter(preview => standings.get(preview) === 'stored').map(preview => preview.id);
  if (stored.length > 0) removeSaved(stored);
  return stored.length;
}

export function creatorSettings(mode: CreatorMode): CreatorSettings {
  return settings.get(mode) ?? {};
}

export function keepCreatorSettings(mode: CreatorMode, patch: CreatorSettings): void {
  settings.set(mode, { ...settings.get(mode), ...patch });
}

/** The collection a creator opened in `openedFor` starts on: the one picked in it last time it opened there. */
export function rememberedCollection(mode: CreatorMode, openedFor: string): string {
  const remembered = settings.get(mode)?.collection;
  return remembered?.openedFor === openedFor ? remembered.chosen : openedFor;
}

/** Discard: drops the draft and the creator's choices, and gives back the images' memory. */
export function discardCreatorDraft(mode: CreatorMode): void {
  const draft = drafts.get(mode);
  if (draft) revokePreviews(draft.previews);
  drafts.delete(mode);
  settings.delete(mode);
  unsettled.delete(mode);
  releaseHeld();
}

/** Every creator's draft, as when Atlas unloads. */
export function discardCreatorDrafts(): void {
  for (const mode of [...drafts.keys()]) discardCreatorDraft(mode);
  settings.clear();
  unsettled.clear();
}
