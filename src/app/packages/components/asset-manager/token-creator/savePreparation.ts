import type { App } from 'obsidian';
import type { ProcessedImage } from '../../../../imageProcessing/imageProcessing';
import { cardArt } from '../../../../ringPanel/cardArt';
import { cardFramed, cardRing, type RingDefaults } from '../../../../ringPanel/cardFrame';
import { cardSource } from '../../../../ringPanel/cardShown';
import { cardVellumChoice, type CardVellumChoice } from '../../../../ringPanel/vellum/cardVellum';
import { readArt, readingOf } from '../../../../ringPanel/vellum/artReadings';
import { paintSavedVellum, type PaintedSavedVellum } from '../../../../ringPanel/vellum/savedVellum';
import { convertWholeArt, type WholeArt } from '../../../../ringPanel/wholeArt';
import type { ShownRing } from '../../../../tokenLooks/shownLook';
import type { PreviewConversionKind } from './creatorDraft';
import { keptArtOf } from './creatorKeptArt';
import { isUntouchedCrop } from './prepareSaveImages';
import type { PreparedSaveCard, PreparedSaveLookup } from './preparedSave';
import { bufferProcessed, cardPrepSignature, cropSaveKey, needsCustomCrop, processedBytes, vellumSaveKey, wholeSaveKey, type PreparedCropBytes } from './savePreparationKeys';
import { cropTokenImage, optimizeUpload } from './tokenImages';
import type { TokenPreview } from './types';

/** Bounded ahead-of-save preparation so pressing Create writes what is already ready without growing memory on huge batches. */
export const MAX_PREP_CARDS = 64;
export const MAX_PREP_BYTES = 32 * 1024 * 1024;
export const PREP_CONCURRENCY = 8;
/** What a converted picture of a token counts for at least while it is made and its size is not known. */
const RESERVED_BYTES = 256 * 1024;
/** What a picture made of `file` may come to: small art is kept as the file it is. */
const reservedFor = (file: File): number => Math.max(RESERVED_BYTES, file.size);
export const PREP_INITIAL_DELAY_MS = 100;
export const PREP_EDIT_REST_MS = 180;

interface Slot<T> {
  readonly key: string;
  readonly controller: AbortController;
  readonly promise: Promise<T>;
  settled: boolean;
  bytes: number;
}

interface CardEntry {
  crop: Slot<PreparedCropBytes> | null;
  whole: Slot<WholeArt | null> | null;
  vellum: Slot<PaintedSavedVellum | null> | null;
  lastSignature: string;
  timer: number | null;
}

/**
 * Prepares token save artifacts (whole art, settled edited crops, stored vellum) in the background while the creator
 * rests between edits. Strict card, byte and concurrency limits keep memory and CPU bounded even when hundreds of
 * images are added at once, and any edit immediately drops and cancels only what it made stale.
 */
export class CreatorSavePreparation implements PreparedSaveLookup {
  private readonly entries = new Map<string, CardEntry>();
  private readonly queued = new Set<string>();
  private readonly queue: string[] = [];
  private latestPreviews = new Map<string, TokenPreview>();
  private latestDefaults: RingDefaults | null = null;
  private running = 0;
  private converting = false;
  /** A save runs: it makes what is missing itself, and nothing is to be made beside it. */
  private saving = false;
  private disposed = false;
  private bytes = 0;
  /** Room kept for cards that started and hold nothing yet. */
  private room = 0;

  constructor(
    private readonly app: App | null,
    private readonly optimizedOf: (id: string, kind: PreviewConversionKind) => Promise<ProcessedImage | undefined>,
    private readonly optimizedKindOf: (id: string) => PreviewConversionKind | undefined,
    private readonly limits: { maxCards?: number; maxBytes?: number; concurrency?: number; initialDelayMs?: number; editRestMs?: number } = {},
  ) {}

  get totalBytes(): number { return this.bytes; }
  get preparedCount(): number { return this.entries.size; }
  private get paused(): boolean { return this.converting || this.saving; }
  pause(): void { this.saving = true; }
  resume(): void { this.saving = false; this.pump(); }

  /** Reconciles cached and scheduled work against the creator's current previews and ring defaults. */
  sync(previews: readonly TokenPreview[], converting: boolean, defaults: RingDefaults): void {
    if (this.disposed) return;
    this.converting = converting;
    this.latestDefaults = defaults;
    const live = new Map(previews.map((preview) => [preview.id, preview]));
    this.latestPreviews = live;
    for (const id of [...this.entries.keys()]) if (!live.has(id)) this.removeEntry(id);

    const maxCards = this.limits.maxCards ?? MAX_PREP_CARDS;
    for (const preview of previews) {
      const entry = this.entries.get(preview.id);
      if (preview.file === null || preview.isOptimizing || preview.refused !== undefined) { if (entry) this.removeEntry(preview.id); continue; }
      const framed = cardFramed(preview, defaults);
      const ring = framed ? cardRing(preview, defaults) : null;
      const choice = cardVellumChoice(preview, ring);
      const cutPaper = this.knownCutPaper(preview, choice, defaults);
      const signature = cardPrepSignature(preview.file, preview, framed, choice, ring, cutPaper);
      if (entry) {
        this.dropStale(entry, preview, preview.file, framed, cutPaper, choice, ring);
        if (entry.lastSignature !== signature) { entry.lastSignature = signature; this.schedule(preview.id, entry, this.limits.editRestMs ?? PREP_EDIT_REST_MS); }
        else if (!this.paused && this.needsWork(entry, preview, preview.file, framed, cutPaper, choice, ring)) this.enqueue(preview.id);
        continue;
      }
      if (this.entries.size >= maxCards) continue;
      const created: CardEntry = { crop: null, whole: null, vellum: null, lastSignature: signature, timer: null };
      this.entries.set(preview.id, created);
      this.schedule(preview.id, created, this.limits.initialDelayMs ?? PREP_INITIAL_DELAY_MS);
    }
    this.pump();
  }

  takeForSave(preview: TokenPreview, framed: boolean, cutPaper: boolean, defaults: RingDefaults, signal?: AbortSignal): PreparedSaveCard {
    const entry = this.entries.get(preview.id);
    const file = preview.file;
    if (!entry || !file) return {};
    const ring = framed ? cardRing(preview, defaults) : null;
    const choice = cardVellumChoice(preview, ring);
    const link = <T>(slot: Slot<T> | null, key: string | null): Promise<T> | undefined => {
      if (!slot || key === null || slot.key !== key || slot.controller.signal.aborted) return undefined;
      if (signal && !slot.settled) {
        if (signal.aborted) slot.controller.abort();
        else signal.addEventListener('abort', () => { if (!slot.settled) slot.controller.abort(); }, { once: true });
      }
      return slot.promise;
    };
    const crop = link(entry.crop, cropSaveKey(file, preview, framed, cutPaper));
    const whole = link(entry.whole, wholeSaveKey(file, cutPaper));
    const vellum = link(entry.vellum, vellumSaveKey(file, preview, framed, cutPaper, choice, ring));
    return { ...(crop && { crop }), ...(whole && { whole }), ...(vellum && { vellum }) };
  }

  dispose(): void {
    this.disposed = true;
    for (const id of [...this.entries.keys()]) this.removeEntry(id);
    this.queue.length = 0;
    this.queued.clear();
    this.latestPreviews.clear();
  }

  private knownCutPaper(preview: TokenPreview, choice: CardVellumChoice | null, defaults: RingDefaults): boolean | null {
    if (!choice || choice.auto) return false;
    const source = this.app ? cardSource(this.app, preview, defaults) : null;
    if (!source) return false;
    const reading = readingOf(source.key);
    return reading === undefined ? null : reading?.surface === 'paper';
  }

  private dropStale(entry: CardEntry, preview: TokenPreview, file: File, framed: boolean, cutPaper: boolean | null, choice: CardVellumChoice | null, ring: ShownRing | null): void {
    if (cutPaper === null) return;
    if (entry.crop && entry.crop.key !== cropSaveKey(file, preview, framed, cutPaper)) this.clearSlot(entry, 'crop');
    if (entry.whole && entry.whole.key !== wholeSaveKey(file, cutPaper)) this.clearSlot(entry, 'whole');
    if (entry.vellum && entry.vellum.key !== vellumSaveKey(file, preview, framed, cutPaper, choice, ring)) this.clearSlot(entry, 'vellum');
  }

  private needsWork(entry: CardEntry, preview: TokenPreview, file: File, framed: boolean, cutPaper: boolean | null, choice: CardVellumChoice | null, ring: ShownRing | null): boolean {
    if (cutPaper === null) return true;
    if (!entry.whole || entry.whole.key !== wholeSaveKey(file, cutPaper)) return true;
    if (entry.crop?.key !== cropSaveKey(file, preview, framed, cutPaper)) return true;
    const vKey = vellumSaveKey(file, preview, framed, cutPaper, choice, ring);
    return vKey !== null && entry.vellum?.key !== vKey;
  }

  private schedule(id: string, entry: CardEntry, delayMs: number): void {
    if (entry.timer !== null) window.clearTimeout(entry.timer);
    if (delayMs <= 0) { entry.timer = null; this.enqueue(id); return; }
    entry.timer = window.setTimeout(() => { entry.timer = null; if (!this.disposed && this.entries.get(id) === entry) this.enqueue(id); }, delayMs);
  }

  private enqueue(id: string): void {
    if (this.queued.has(id)) return;
    this.queued.add(id);
    this.queue.push(id);
    this.pump();
  }

  private pump(): void {
    const concurrency = this.limits.concurrency ?? PREP_CONCURRENCY;
    const maxBytes = this.limits.maxBytes ?? MAX_PREP_BYTES;
    while (!this.disposed && !this.paused && this.running < concurrency && this.queue.length > 0) {
      const id = this.queue[0]!;
      const entry = this.entries.get(id);
      const preview = this.latestPreviews.get(id);
      // Its whole art and its crop; what is freed or turns out smaller lets the next one in.
      const room = preview?.file ? 2 * reservedFor(preview.file) : 0;
      if (room <= maxBytes && this.bytes + this.room + room > maxBytes) return;
      this.queue.shift();
      this.queued.delete(id);
      // One that would fill it alone is made when Create is pressed.
      if (!entry || !preview?.file || !this.latestDefaults || room > maxBytes) continue;
      this.running++;
      this.room += room;
      let waits = true;
      const begun = (): void => { if (waits) this.room -= room; waits = false; };
      void this.prepareCard(id, entry, preview, preview.file, this.latestDefaults, begun).finally(() => { begun(); this.running--; this.pump(); });
    }
  }

  private startSlot<T>(entry: CardEntry, field: 'crop' | 'whole' | 'vellum', key: string, sizeOf: (value: T) => number, run: (signal: AbortSignal) => Promise<T>, swallow: T | undefined, reserved = RESERVED_BYTES): Promise<T> {
    this.clearSlot(entry, field);
    const controller = new AbortController();
    const slot: Slot<T> = {
      key, controller, settled: false, bytes: reserved,
      promise: run(controller.signal).then((value) => {
        slot.settled = true;
        if (entry[field] === slot) { this.bytes += sizeOf(value) - slot.bytes; slot.bytes = sizeOf(value); }
        return value;
      }, (error: unknown) => {
        slot.settled = true;
        if (entry[field] === slot) this.clearSlot(entry, field);
        if (swallow !== undefined) return swallow;
        throw error;
      }),
    };
    slot.promise.catch(() => undefined);
    this.bytes += reserved;
    (entry as Record<'crop' | 'whole' | 'vellum', Slot<unknown> | null>)[field] = slot;
    return slot.promise;
  }

  private async prepareCard(id: string, entry: CardEntry, preview: TokenPreview, file: File, defaults: RingDefaults, begun: () => void): Promise<void> {
    const startSig = entry.lastSignature;
    const stillCurrent = (): boolean => !this.disposed && this.entries.get(id) === entry && entry.lastSignature === startSig;
    const framed = cardFramed(preview, defaults);
    const ring = framed ? cardRing(preview, defaults) : null;
    const choice = cardVellumChoice(preview, ring);
    let cutPaper = this.knownCutPaper(preview, choice, defaults);
    if (cutPaper === null && choice && !choice.auto && this.app) {
      const source = cardSource(this.app, preview, defaults);
      const reading = source ? await readArt(source).catch(() => null) : null;
      if (!stillCurrent()) return;
      cutPaper = reading?.surface === 'paper';
    }
    const resolvedCut = cutPaper ?? false;
    const kept = await keptArtOf('token', file);
    if (!stillCurrent()) return;
    const maxBytes = this.limits.maxBytes ?? MAX_PREP_BYTES;

    begun();
    const wKey = wholeSaveKey(file, resolvedCut);
    const wholePromise = entry.whole?.key === wKey
      ? entry.whole.promise
      : this.startSlot<WholeArt | null>(entry, 'whole', wKey, (w) => w?.bytes.byteLength ?? 0, (sig) => (kept ? Promise.resolve(null) : convertWholeArt(file, sig, resolvedCut, true)), null, kept ? 0 : reservedFor(file));

    let cropPromise: Promise<PreparedCropBytes | undefined> = Promise.resolve(undefined);
    // Kept art is saved as the file it is: nothing of it is made ahead, and its bytes are not held twice.
    if (!kept) {
      const cKey = cropSaveKey(file, preview, framed, resolvedCut);
      const custom = needsCustomCrop(preview, framed, resolvedCut, this.optimizedKindOf(preview.id));
      cropPromise = entry.crop?.key === cKey
        ? entry.crop.promise
        : this.startSlot<PreparedCropBytes>(entry, 'crop', cKey, (c) => processedBytes(c.processed), async (sig) => {
          if (!custom) {
            const optimized = await this.optimizedOf(preview.id, framed ? 'default-crop' : 'whole');
            if (!optimized) throw new Error('No optimized preview');
            return bufferProcessed(optimized);
          }
          const result = !resolvedCut && !framed && isUntouchedCrop(preview, false)
            ? await optimizeUpload(file, 'token', { signal: sig, thumbnail: true, background: true })
            : await cropTokenImage(file, preview.imageScale, preview.imagePosition, sig, true, framed, resolvedCut, false);
          return bufferProcessed(result);
        }, undefined, reservedFor(file));
    }

    const vellumTask = wholePromise.then(async (whole) => {
      if (!stillCurrent() || this.paused || this.bytes >= maxBytes) return;
      const vKey = vellumSaveKey(file, preview, framed, resolvedCut, choice, ring);
      if (!vKey || !choice || entry.vellum?.key === vKey) return;
      let artStill: { still: Blob; moving: boolean } | null = null;
      if (whole) artStill = { still: new Blob([whole.bytes]), moving: false };
      else if (kept) {
        const optimized = await this.optimizedOf(preview.id, 'whole');
        if (!optimized || !stillCurrent()) return;
        artStill = { still: optimized.thumbnail ?? optimized.image, moving: true };
      }
      if (!artStill) return;
      const lookArt = whole ? cardArt('prepared', preview.imageScale, preview.imagePosition, whole, framed) : null;
      const look = { ...preview.look, ...(lookArt && { art: lookArt }) };
      await this.startSlot<PaintedSavedVellum | null>(entry, 'vellum', vKey, (v) => v?.bytes.byteLength ?? 0, (sig) =>
        paintSavedVellum(defaults, { look: Object.keys(look).length > 0 ? look : undefined, showRing: framed, name: preview.name, art: artStill }, choice, {
          signal: sig, behind: true,
        }), null);
    });
    await Promise.all([vellumTask, cropPromise.catch(() => undefined)]);
  }

  private clearSlot(entry: CardEntry, field: 'crop' | 'whole' | 'vellum'): void {
    const slot = entry[field];
    if (!slot) return;
    entry[field] = null;
    this.bytes = Math.max(0, this.bytes - slot.bytes);
    if (!slot.settled) slot.controller.abort();
  }

  private removeEntry(id: string): void {
    const entry = this.entries.get(id);
    if (!entry) return;
    this.entries.delete(id);
    if (entry.timer !== null) window.clearTimeout(entry.timer);
    for (const field of ['crop', 'whole', 'vellum'] as const) this.clearSlot(entry, field);
  }
}
