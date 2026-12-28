import { useEffect, useRef, useState } from 'react';
import type { TFile } from 'obsidian';
import { thumbnailPixels } from './thumbnailPixels';
import type { VaultImageThumbnails } from './vaultImageThumbnails';

interface VaultThumbnailRequest {
  /** How far from being seen it is: 0 in view, more the further off; what is nearer is made first. */
  rank: number;
  /** Asks for nothing new, as while the list is flung past it; what is made already still shows. */
  paused: boolean;
}

/**
 * A vault image's thumbnail as a list shows it: its URL, null when it has none, undefined while it is made. One made
 * already is there at once; one nobody waits for any more, since its row left the list, is not made.
 */
export function useVaultThumbnail(file: TFile | null, thumbnails: VaultImageThumbnails, { rank, paused }: VaultThumbnailRequest): string | null | undefined {
  const pixels = thumbnailPixels();
  const key = file ? `${file.path}|${file.stat.mtime}|${file.stat.size}|${pixels}` : '';
  const cached = file ? thumbnails.peek(file, pixels) : null;
  // While this row stands the cache keeps its picture: the address of one given back shows nothing.
  useEffect(() => (file ? thumbnails.hold(file, pixels) : undefined), [file, key, pixels, thumbnails]);
  const [loaded, setLoaded] = useState<{ key: string; url: string | null } | null>(null);
  const rankRef = useRef(rank);
  rankRef.current = rank;
  const url = cached !== undefined ? cached : loaded?.key === key ? loaded.url : undefined;
  const wanted = url === undefined && !paused;

  useEffect(() => {
    if (!file || !wanted) return undefined;
    const abort = new AbortController();
    void thumbnails.load(file, abort.signal, { rank: rankRef.current, pixels }).then((made) => {
      if (!abort.signal.aborted) setLoaded({ key, url: made });
    });
    return () => abort.abort();
  }, [file, key, pixels, thumbnails, wanted]);

  useEffect(() => {
    if (file && wanted) thumbnails.reprioritize(file, rank, pixels);
  }, [file, thumbnails, rank, pixels, wanted]);

  return url;
}
