import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { useStore } from 'zustand';
import type { BookSession } from '../../book/BookSession';
import { detectBookCrop, insetsForCustom, NO_CROP, type CropDocument, type CropInsets } from '../../read/pageCrop';

/**
 * Per-document lazy auto-crop cache and React hook: resolves the active `CropInsets` for a book
 * (`NO_CROP` when off, clamped custom insets when custom, or lazily measured & cached auto insets).
 */

interface AutoCropEntry {
  value: CropInsets;
  ready: boolean;
  started: boolean;
  readonly listeners: Set<() => void>;
}

const cache = new WeakMap<object, AutoCropEntry>();

function entryOf(document: object): AutoCropEntry {
  let entry = cache.get(document);
  if (!entry) {
    entry = { value: NO_CROP, ready: false, started: false, listeners: new Set() };
    cache.set(document, entry);
  }
  return entry;
}

/** Synchronously returns the cached auto-crop insets for `document`, or `null` if not yet measured. */
export function cachedAutoCrop(document: object): CropInsets | null {
  const entry = cache.get(document);
  return entry?.ready ? entry.value : null;
}

function ensureAutoCrop(document: CropDocument): void {
  const entry = entryOf(document);
  if (entry.started) return;
  entry.started = true;
  void detectBookCrop(document).then(
    (insets) => {
      entry.value = insets;
      entry.ready = true;
      for (const listener of entry.listeners) listener();
    },
    () => {
      entry.value = NO_CROP;
      entry.ready = true;
      for (const listener of entry.listeners) listener();
    },
  );
}

/** Subscribes to the book's effective `CropInsets`; only runs `detectBookCrop` lazily when `crop.mode === 'auto'`. */
export function useBookCrop(session: Pick<BookSession, 'document' | 'reader'>): CropInsets {
  const crop = useStore(session.reader.store, (record) => record.crop);
  const auto = crop?.mode === 'auto';
  const entry = entryOf(session.document);

  const subscribe = useMemo(
    () => (listener: () => void): (() => void) => {
      entry.listeners.add(listener);
      return () => entry.listeners.delete(listener);
    },
    [entry],
  );
  const detected = useSyncExternalStore(subscribe, () => entry.value);

  useEffect(() => {
    if (auto) ensureAutoCrop(session.document);
  }, [auto, session.document]);

  return useMemo(() => {
    if (!crop || crop.mode === 'off') return NO_CROP;
    if (crop.mode === 'auto') return detected;
    return insetsForCustom(crop.x, crop.y);
  }, [crop, detected]);
}
