import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ProcessedImage } from '../../../../imageProcessing/imageProcessing';
import { ImageTooLargeError, ImageUnsupportedError } from '../../../../imageProcessing/imageProcessing';
import { VideoMapRefusedError } from '../../../../import/videoMaps/videoMapConversion';
import { takesVideo } from './creatorKeptArt';
import { convertForPreview } from './tokenImages';
import type { CreatorMode, EditTokenInput, PreviewImage, TokenPreview, TokenPreviewPatch } from './types';
import type { ShownRing } from '../../../../tokenLooks/shownLook';
import { previewFromEdit, previewFromImage, releasePreview, revokeIfBlob, updatedPreview, withQueuedPatches } from './previewItems';
import { useBatchProgress } from './useBatchProgress';
import type { ProgressCount } from '../../primitives/useLingeringTask';
import type { App } from 'obsidian';
import { previewLookPatch } from '../../../../ringPanel/creatorLook';
import { cardRing, ringDefaultsOf } from '../../../../ringPanel/cardFrame';
import { creatorDraft, dropSavedPreviews, keepCreatorDraft, takeCreatorDraft, type KeptConversion, type PreviewConversionKind } from './creatorDraft';
import type { PreparedSaveLookup } from './preparedSave';
import { useSavePreparation } from './useSavePreparation';

export interface TokenPreviewsApi {
  previews: TokenPreview[];
  /** The cards as they are now, with changes made since this render. */
  current: () => readonly TokenPreview[];
  selectedIds: string[];
  addFiles: (files: File[]) => void;
  addImages: (images: PreviewImage[]) => void;
  toggleTag: (tag: string) => void;
  /** Starts over with a card for each of `editTokens`, or with none. */
  reset: (editTokens?: readonly EditTokenInput[]) => void;
  remove: (id: string) => void;
  /** Removes several previews in one list update, e.g. the ones a save just stored. */
  removeMany: (ids: readonly string[]) => void;
  removeSelected: () => void;
  selectAll: () => void;
  deselectAll: () => void;
  toggleSelected: (id: string) => void;
  update: (id: string, patch: TokenPreviewPatch) => void;
  /** Gives every selected card `patch`, or what it says for each. */
  updateSelected: (patch: TokenPreviewPatch | ((card: TokenPreview) => TokenPreviewPatch)) => void;
  /** Changes what the ring panel touched on the selected cards, and only that. */
  changeSelectedLooks: (change: Parameters<typeof previewLookPatch>[1]) => void;
  /** Whether a card shows a ring now (`cardRing`): its frame, crop and saved switch follow it. */
  framed: (card: Pick<TokenPreview, 'look' | 'showRing'>) => boolean;
  /** The background conversion of this preview once it settles, if it produced `kind`. */
  waitForOptimized: (id: string, kind: PreviewConversionKind) => Promise<ProcessedImage | undefined>;
  /** Background-prepared save artifacts (whole art, settled crops, stored vellum) ready to reuse on Create. */
  preparedSave?: PreparedSaveLookup | undefined;
  /** How far the conversion of the images added last is, or null when none runs. */
  optimization: ProgressCount | null;
}

/**
 * Finished conversions reach the preview list at most this often. Each list
 * update renders the grid again, so with thousands of previews one update per
 * image made a large import crawl.
 */
const PATCH_FLUSH_MS = 150;

interface PendingOptimization {
  result: Promise<ProcessedImage | undefined>;
  kind: PreviewConversionKind;
  controller: AbortController;
  settled: boolean;
}

/**
 * Owns the preview list of the token creator: file intake, background
 * conversion, selection and per-preview edits. Uploads are converted in
 * parallel by the image workers and their results reach the list in batches;
 * removing a preview cancels its conversion. Blob URLs are revoked when a
 * preview is removed or on unmount. With `keepsDraft` (creating, not editing)
 * the list starts from the draft a closed creator left and is kept as the draft
 * when this one closes (`creatorDraft.ts`), conversions that had not finished
 * starting again on the next open. With `creates`, what a save of new tokens needs is made ahead of it. Whether a card is framed follows the ring it shows, by `app`'s default ring.
 */
export function useTokenPreviews(mode: CreatorMode, keepsDraft = false, app: App | null = null, creates = keepsDraft): TokenPreviewsApi {
  const [restored] = useState(() => (keepsDraft ? creatorDraft(mode) : undefined));
  const [previews, setPreviews] = useState<TokenPreview[]>(() => [...(restored?.previews ?? [])]);
  const previewsRef = useRef(previews);
  const liveIds = useRef(new Set(previews.map((p) => p.id)));
  const keepsDraftRef = useRef(keepsDraft);
  keepsDraftRef.current = keepsDraft;
  const closed = useRef(false);
  const ringOf = useCallback((card: Pick<TokenPreview, 'look' | 'showRing'>): ShownRing | null => (mode === 'token' ? cardRing(card, ringDefaultsOf(app)) : null), [mode, app]);
  const framed = useCallback((card: Pick<TokenPreview, 'look' | 'showRing'>): boolean => ringOf(card) !== null, [ringOf]);
  const changePreviews = useCallback((update: (current: TokenPreview[]) => TokenPreview[]): void => {
    const next = update(previewsRef.current);
    previewsRef.current = next;
    liveIds.current = new Set(next.map((p) => p.id));
    setPreviews(next);
  }, []);

  const pendingRef = useRef(new Map<string, PendingOptimization>(
    [...(restored?.conversions ?? [])].map(([id, kept]) => [id, { ...kept, controller: new AbortController(), settled: true }]),
  ));
  const { progress: optimization, start: startOptimizations, finish: finishOptimizations, drop: dropOptimization, clear: clearOptimizations } = useBatchProgress();

  // Finished conversions wait here until the next flush applies them in one list update.
  const queuedPatches = useRef(new Map<string, Partial<TokenPreview>>());
  const queuedFinishes = useRef(0);
  const flushTimer = useRef<number | null>(null);

  const flushQueued = useCallback((): void => {
    flushTimer.current = null;
    const patches = queuedPatches.current;
    const finished = queuedFinishes.current;
    queuedPatches.current = new Map();
    queuedFinishes.current = 0;
    if (finished > 0) finishOptimizations(finished);
    patches.forEach((patch, id) => { if (!liveIds.current.has(id) && patch.previewUrl) revokeIfBlob(patch.previewUrl); });
    if (![...patches.keys()].some((id) => liveIds.current.has(id))) return;
    changePreviews((prev) => withQueuedPatches(prev, patches));
  }, [changePreviews, finishOptimizations]);

  const scheduleFlush = useCallback((): void => {
    flushTimer.current ??= window.setTimeout(flushQueued, PATCH_FLUSH_MS);
  }, [flushQueued]);

  const queuePatch = useCallback((id: string, patch: Partial<TokenPreview>): void => {
    const earlier = queuedPatches.current.get(id);
    if (earlier?.previewUrl && patch.previewUrl) revokeIfBlob(earlier.previewUrl);
    queuedPatches.current.set(id, { ...earlier, ...patch });
    scheduleFlush();
  }, [scheduleFlush]);

  const cancelOptimization = useCallback((id: string): void => {
    const pending = pendingRef.current.get(id);
    pendingRef.current.delete(id);
    if (!pending || pending.settled) return;
    pending.controller.abort();
    dropOptimization();
  }, [dropOptimization]);
  const cancelAllOptimizations = useCallback((): void => {
    pendingRef.current.forEach(pending => pending.controller.abort());
    pendingRef.current.clear();
    if (flushTimer.current !== null) window.clearTimeout(flushTimer.current);
    flushTimer.current = null;
    queuedPatches.current.forEach((patch) => { if (patch.previewUrl) revokeIfBlob(patch.previewUrl); });
    queuedPatches.current.clear();
    queuedFinishes.current = 0;
    clearOptimizations();
  }, [clearOptimizations]);

  const patchPreview = useCallback((id: string, patch: TokenPreviewPatch): void => {
    changePreviews((prev) => prev.map((p) => (p.id === id ? updatedPreview(p, patch, framed) : p)));
  }, [changePreviews, framed]);

  const optimizeOne = useCallback(async (preview: TokenPreview, cropped: boolean, signal: AbortSignal): Promise<ProcessedImage | undefined> => {
    const { file } = preview;
    if (!file) return undefined;
    try {
      const result = await convertForPreview(file, mode, cropped, signal);
      if (!signal.aborted && liveIds.current.has(preview.id)) {
        queuePatch(preview.id, {
          scaledDown: result.scaledDown,
          previewUrl: URL.createObjectURL(result.sourcePreview ?? result.preview ?? result.image),
          isOptimizing: false,
        });
      }
      return result;
    } catch (error) {
      if (signal.aborted) return undefined;
      console.error(`[TokenCreator] Failed to optimize ${preview.name}:`, error);
      if (!liveIds.current.has(preview.id)) return undefined;
      // An image the browser cannot open is never shown as itself, which would end the window; the card says why instead.
      if (error instanceof ImageTooLargeError || error instanceof ImageUnsupportedError || error instanceof VideoMapRefusedError) queuePatch(preview.id, { isOptimizing: false, refused: error.message });
      // Otherwise the upload itself, so the user can see which image failed.
      else queuePatch(preview.id, { previewUrl: URL.createObjectURL(file), isOptimizing: false });
      return undefined;
    }
  }, [mode, queuePatch]);

  const startConversions = useCallback((fresh: readonly TokenPreview[]): void => {
    startOptimizations(fresh.length);
    for (const preview of fresh) {
      const controller = new AbortController();
      const cropped = framed(preview);
      const pending: PendingOptimization = {
        controller, settled: false, kind: cropped ? 'default-crop' : 'whole',
        result: optimizeOne(preview, cropped, controller.signal),
      };
      void pending.result.finally(() => {
        pending.settled = true;
        if (controller.signal.aborted) return;
        queuedFinishes.current += 1;
        scheduleFlush();
      });
      pendingRef.current.set(preview.id, pending);
    }
  }, [framed, optimizeOne, startOptimizations, scheduleFlush]);

  const addImages = useCallback((images: PreviewImage[]): void => {
    // A statblock or a vault image is added once; the same key never names both. A card with an id is asked for as it is.
    const sourceOf = (image: Pick<PreviewImage, 'statblockPath' | 'vaultPath'>): string | undefined => image.statblockPath ?? image.vaultPath;
    const paths = new Set(previewsRef.current.filter(p => !images.some(image => image.id === p.id)).flatMap(p => sourceOf(p) ?? []));
    const fresh = images.filter(image => {
      const source = sourceOf(image);
      const takes = image.file.type.startsWith('image/') || takesVideo(mode, image.file.name);
      if (!takes || (source && image.id === undefined && paths.has(source))) return false;
      if (source) paths.add(source);
      return true;
    }).map(previewFromImage);
    if (fresh.length === 0) return;
    // An image for a card that is there takes its place, where it stands.
    const replacing = new Map(fresh.filter(p => liveIds.current.has(p.id)).map(p => [p.id, p]));
    replacing.forEach((_, id) => cancelOptimization(id));
    previewsRef.current.forEach(p => { if (replacing.has(p.id)) releasePreview(p); });
    changePreviews((prev) => [...prev.map(p => replacing.get(p.id) ?? p), ...fresh.filter(p => !replacing.has(p.id))]);
    startConversions(fresh);
  }, [mode, changePreviews, startConversions, cancelOptimization]);

  useEffect(() => () => {
    closed.current = true;
    if (!keepsDraftRef.current) {
      cancelAllOptimizations();
      previewsRef.current.forEach(releasePreview);
      previewsRef.current = [];
      return;
    }
    // Conversions that finished but were not shown yet go into the draft; those still running start again next time.
    const kept = withQueuedPatches(previewsRef.current, queuedPatches.current);
    kept.forEach(({ id }) => queuedPatches.current.delete(id));
    const conversions = new Map<string, KeptConversion>();
    pendingRef.current.forEach(({ result, kind, settled }, id) => { if (settled) conversions.set(id, { result, kind }); });
    cancelAllOptimizations();
    keepCreatorDraft(mode, { previews: kept, conversions });
    previewsRef.current = [];
  }, [cancelAllOptimizations, mode]);

  const reset = useCallback((editTokens: readonly EditTokenInput[] = []): void => {
    previewsRef.current.forEach(releasePreview);
    cancelAllOptimizations();
    changePreviews(() => editTokens.map((token) => previewFromEdit(token, ringOf)));
  }, [changePreviews, cancelAllOptimizations, ringOf]);

  const removeMany = useCallback((ids: readonly string[]): void => {
    if (closed.current) return keepsDraftRef.current ? dropSavedPreviews(mode, ids) : undefined;
    const removed = new Set(ids);
    changePreviews((prev) => {
      prev.filter((p) => removed.has(p.id)).forEach(releasePreview);
      return prev.filter((p) => !removed.has(p.id));
    });
    removed.forEach(cancelOptimization);
  }, [mode, changePreviews, cancelOptimization]);

  // A draft's images whose conversion had not finished convert again; the others keep theirs.
  useEffect(() => {
    if (!restored) return undefined;
    const release = takeCreatorDraft(mode, restored, removeMany);
    const waiting = restored.previews.filter(p => liveIds.current.has(p.id) && p.isOptimizing && p.file && !p.refused);
    if (waiting.length > 0) startConversions(waiting);
    return release;
  }, [restored, mode, startConversions, removeMany]);

  const remove = useCallback((id: string): void => removeMany([id]), [removeMany]);
  const removeSelected = useCallback((): void => removeMany(previewsRef.current.filter((p) => p.isSelected).map((p) => p.id)), [removeMany]);
  const selectWhere = useCallback((wanted: (preview: TokenPreview) => boolean): void => {
    changePreviews((prev) => prev.map((p) => (p.isSelected === wanted(p) ? p : { ...p, isSelected: !p.isSelected })));
  }, [changePreviews]);
  const toggleSelected = useCallback((id: string): void => {
    changePreviews((prev) => prev.map((p) => (p.id === id ? { ...p, isSelected: !p.isSelected } : p)));
  }, [changePreviews]);
  const updateSelected = useCallback((patch: TokenPreviewPatch | ((card: TokenPreview) => TokenPreviewPatch)): void => {
    changePreviews((prev) => prev.map((p) => (p.isSelected ? updatedPreview(p, typeof patch === 'function' ? patch(p) : patch, framed) : p)));
  }, [changePreviews, framed]);

  const waitForOptimized = useCallback(async (id: string, kind: PreviewConversionKind): Promise<ProcessedImage | undefined> => {
    const pending = pendingRef.current.get(id);
    return pending?.kind === kind ? pending.result : undefined;
  }, []);
  const optimizedKindOf = useCallback((id: string): PreviewConversionKind | undefined => pendingRef.current.get(id)?.kind, []);
  const preparedSave = useSavePreparation(app, mode, creates, previews, optimization !== null, waitForOptimized, optimizedKindOf);

  const selectedIds = useMemo(() => previews.filter((p) => p.isSelected).map((p) => p.id), [previews]);

  return {
    previews,
    current: () => previewsRef.current,
    selectedIds,
    addFiles: files => addImages(files.map(file => ({ file }))),
    addImages,
    toggleTag: tag => changePreviews(current => {
      const remove = current.filter(p => p.isSelected).every(p => p.tags?.includes(tag));
      return current.map(p => p.isSelected ? { ...p, tags: remove ? (p.tags ?? []).filter(t => t !== tag) : [...new Set([...(p.tags ?? []), tag])] } : p);
    }),
    reset,
    remove,
    removeMany,
    removeSelected,
    selectAll: () => selectWhere(() => true),
    deselectAll: () => selectWhere(() => false),
    toggleSelected,
    update: patchPreview,
    updateSelected,
    changeSelectedLooks: (change) => changePreviews((prev) => prev.map((p) => (p.isSelected ? updatedPreview(p, previewLookPatch(p, change), framed) : p))),
    framed,
    waitForOptimized,
    preparedSave,
    optimization,
  };
}
