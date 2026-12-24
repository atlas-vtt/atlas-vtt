import { useEffect } from 'react';

/**
 * Object URLs of vellum pictures and cut-out art that cards show. One let go while a card shows it is revoked once no
 * card shows it any more: a picture that is shown is never revoked under it.
 */
const showing = new Map<string, number>();
const letGo = new Set<string>();

function show(url: string): () => void {
  showing.set(url, (showing.get(url) ?? 0) + 1);
  return () => {
    const left = (showing.get(url) ?? 1) - 1;
    if (left > 0) {
      showing.set(url, left);
      return;
    }
    showing.delete(url);
    if (letGo.delete(url)) URL.revokeObjectURL(url);
  };
}

/** `url` is kept by nothing any more: revoked now, or once no card shows it. */
export function letGoOfUrl(url: string): void {
  if (showing.has(url)) letGo.add(url);
  else URL.revokeObjectURL(url);
}

/** Revokes every URL let go of that a card still showed: Atlas unloads, and its cards with it. */
export function revokeLetGoUrls(): void {
  for (const url of letGo) URL.revokeObjectURL(url);
  letGo.clear();
  showing.clear();
}

/** Marks `urls` as shown by the calling card while it shows them. */
export function useShownUrls(...urls: readonly (string | null)[]): void {
  const key = urls.filter((url) => url?.startsWith('blob:')).join('\n');
  useEffect(() => {
    if (!key) return undefined;
    const releases = key.split('\n').map(show);
    return () => releases.forEach((release) => release());
  }, [key]);
}
